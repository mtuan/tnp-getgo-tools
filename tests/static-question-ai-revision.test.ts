import assert from "node:assert/strict";
import test from "node:test";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import { onDemandValidationPolicy, withOnDemandValidationPolicy } from "../src/features/ai/main/codex-cli-ai.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";
import { dynamicConversationCommands, findConversationCommand, staticRevisionInstruction } from "../src/features/ai/domain/conversation-commands.js";
import { setStaticAnswer } from "../src/features/ai/domain/set-static-answer.js";
import { parseConversationImageRevision } from "../src/features/ai/main/conversation-image-revision.js";

test("spawned AI work runs broad validation only when explicitly requested", () => {
  const prompt = withOnDemandValidationPolicy("Repair the selected image.");
  assert.match(prompt, /unless the administrator explicitly requests that exact check/);
  assert.match(prompt, /overrides automatic validation or completion checklists/);
  assert.match(prompt, /Do not probe a validation command with --help/);
  assert.equal(prompt.endsWith(onDemandValidationPolicy), true);
});

test("an explicit static answer command preserves the rest of the question", () => {
  const question = {
    question_no: 1,
    text_en: "Which figure?",
    answer: { type: "image_choice", correct: "A", choices: { A: "asset:a.png", B: "asset:b.png" } },
    explanation: { en: "The solution.", vi: "Lời giải." },
  };
  const input = { operation: "answer", context: {}, question, route: "/quiz/q1", instructions: "/set-answer b" } as const;
  const result = setStaticAnswer(input);
  assert.equal(result.model, "getgo-set-static-answer");
  assert.deepEqual(applyAiAnswer(question, result), { ...question, answer: { ...question.answer, correct: "B" } });
  assert.throws(() => setStaticAnswer({ ...input, instructions: "/set-answer F" }), /no choice F/);
});

test("the static repair command requires one consistent question-wide revision", () => {
  const command = findConversationCommand("/fix-static the marked answer and solution are wrong");
  assert.equal(command?.name, "/fix-static");
  assert.equal(command?.imageAction, undefined);
  assert.match(command?.instruction ?? "", /English and Vietnamese wording/);
  assert.match(command?.instruction ?? "", /correct choice or free-response value/);
  assert.match(command?.instruction ?? "", /Re-solve the final revised question/);
  const instruction = staticRevisionInstruction("/fix-static the marked answer and solution are wrong");
  assert.match(instruction, /complete static record as one coherent question/);
  assert.match(instruction, /the marked answer and solution are wrong$/);
  assert.equal(dynamicConversationCommands.find(item => item.name === "/fix-static"), command);
});

test("the verify-answer command returns a verdict and fixes only real errors", () => {
  const command = findConversationCommand("/verify-answer");
  assert.equal(command?.name, "/verify-answer");
  assert.equal(command?.imageAction, undefined);
  assert.match(command?.instruction ?? "", /solve the question yourself/);
  assert.match(command?.instruction ?? "", /verdict "needs_review"/);
  assert.match(command?.instruction ?? "", /Do not rewrite an explanation that is correct/);
  assert.equal(dynamicConversationCommands.find(item => item.name === "/verify-answer"), command);
  assert.match(staticRevisionInstruction("/verify-answer check units"), /check units$/);
});

test("a static revision carries guidance and images and produces an editable draft", async () => {
  const question = {
    question_no: 6,
    text_en: "Original wording",
    image_datas: ["asset:figure.png"],
    answer: { type: "input", correct: "Unknown", inputType: "number", unit: "11" },
  };
  const instructions = "Read the missing length from the diagram.";
  const provider = { async generate(request) {
    assert.equal(request.promptCacheKey, "getgo-static-revision-v1");
    assert.equal(request.payload.administratorInstructions, instructions);
    assert.deepEqual(request.payload.context.imagePaths, ["/quiz/assets/figure.png"]);
    assert.match(request.systemPrompt, /wording, choices, correct key or value, unit, and both explanations are mutually consistent/);
    assert.match(request.systemPrompt, /update all of them in the same result/);
    return { model: "test", output: {
      correctChoice: "", correctValue: "11", explanation: { en: "English solution", vi: "Lời giải" },
      revision: { textEn: "Revised wording", textVi: "Đề bài", unit: "cm", choices: [] },
    } };
  } } as Pick<CliAiProvider, "generate">;
  const result = await solveStaticQuestion(provider as CliAiProvider, {
    question, revisionInstruction: instructions, imagePaths: ["/quiz/assets/figure.png"],
  });
  const draft = applyAiAnswer(question, result);
  assert.equal(draft.text_en, "Revised wording");
  assert.equal(draft.text_vn, "Đề bài");
  assert.deepEqual(draft.image_datas, question.image_datas);
  assert.deepEqual(draft.answer, { type: "input", correct: 11, inputType: "number", unit: "cm" });
  assert.equal(question.answer.correct, "Unknown");
});

test("a static revision can update text and numeric choices without overwriting image options", () => {
  const question = { question_no: 1, answer: { type: "image_choice", correct: "A",
    choices: { A: "Old text", B: "asset:figure.png", C: 8 } } };
  const result = {
    correctChoice: "B", correctValue: "", model: "test", explanation: { en: "Solution", vi: "Lời giải" },
    revision: { textEn: "Prompt", textVi: "Đề bài", unit: "", choices: [{ key: "A", value: "New text" }, { key: "C", value: "12" }] },
  };
  assert.deepEqual(applyAiAnswer(question, result).answer, {
    type: "image_choice", correct: "B", choices: { A: "New text", B: "asset:figure.png", C: 12 },
  });
  const replaced = applyAiAnswer(question, {
    ...result, revision: { ...result.revision, choices: [{ key: "B", value: "![Repaired figure](asset:repaired.png?width=80&height=40&size=custom)" }] },
  });
  assert.equal((replaced.answer as typeof question.answer).choices.B, "![Repaired figure](asset:repaired.png?width=80&height=40&size=custom)");
  for (const choice of [{ key: "B", value: "" }, { key: "F", value: "Unknown choice" }])
    assert.throws(() => applyAiAnswer(question, {
      ...result, revision: { ...result.revision, choices: [choice] },
    }), /invalid edit/);
});

test("the combine command replaces standalone and inline art with one figure", () => {
  const question = {
    question_no: 4,
    text_en: "Use ![Left](asset:left.png) and ![Right](asset:right.png).",
    text_vn: "Dùng ![Trái](asset:left.png) và ![Phải](asset:right.png).",
    image_datas: ["asset:left.png", "asset:right.png"],
    answer: { type: "text_choice", correct: "A", choices: { A: "3" } },
    explanation: { en: "Solution", vi: "Lời giải" },
  };
  const response = {
    aiResponse: "Combined the artwork.",
    bodyImages: ["asset:combined.png"],
    textEn: "Use and. ![Artwork](asset:combined.png)",
    textVi: "Dùng và. ![Hình](asset:combined.png)",
    choices: [],
  };
  const result = parseConversationImageRevision(question, "combine-body", response, "test");
  const draft = applyAiAnswer(question, result);
  assert.deepEqual(draft.image_datas, ["asset:combined.png"]);
  assert.equal(draft.text_en, response.textEn);
  assert.equal(draft.text_vn, response.textVi);
  assert.deepEqual(draft.answer, question.answer);
  assert.deepEqual(draft.explanation, question.explanation);
  assert.throws(() => parseConversationImageRevision(question, "combine-body", {
    ...response, textEn: null,
  }, "test"), /exactly one combined/);
});

test("the option command replaces a combined sheet and preserves text-only and mixed choices", () => {
  const question = { question_no: 1, text_en: "Which figure?",
    image_datas: ["asset:options-sheet.png", "asset:body.png"],
    answer: { type: "image_choice", correct: "B", otherChoiceKey: "C", choices: { A: "(A)", B: "Blue", C: "None" } },
  };
  const response = { aiResponse: "Split the choices.", bodyImages: ["asset:body.png"], textEn: null, textVi: null,
    choices: [{ key: "A", value: "asset:option-a.png" }, { key: "B", value: "Blue ![Figure](asset:option-b.png)" }],
  };
  const draft = applyAiAnswer(question, parseConversationImageRevision(question, "split-choices", response, "test"));
  assert.deepEqual(draft.image_datas, ["asset:body.png"]);
  assert.deepEqual(draft.answer, {
    ...question.answer, choices: { A: "asset:option-a.png", B: "Blue ![Figure](asset:option-b.png)", C: "None" },
  });
  const reExtract = findConversationCommand("/re-extract-images")?.imageAction;
  assert.equal(reExtract, "re-extract");
  const fullDraft = applyAiAnswer(question, parseConversationImageRevision(question, reExtract, {
    ...response, bodyImages: ["asset:re-extracted-body.png"],
  }, "test"));
  assert.deepEqual(fullDraft.image_datas, ["asset:re-extracted-body.png"]);
  assert.deepEqual(fullDraft.answer, draft.answer);
  assert.throws(() => parseConversationImageRevision(question, "split-choices", {
    ...response, choices: [response.choices[0], { key: "B", value: "Blue ![Figure](asset:option-a.png)" }],
  }, "test"), /reused artwork/);
});

test("cleanup forwards the direction after its command and returns an image-only proposal", async () => {
  const message = "/clean-image at the sides of option A";
  const command = findConversationCommand(message);
  assert.equal(command?.imageAction, "clean");
  assert.equal(findConversationCommand("/clean-images"), undefined);
  const question = { question_no: 1, text_en: "Which figure?", image_datas: ["asset:body.png"],
    answer: { type: "image_choice", correct: "A", choices: { A: "asset:original.png" } },
  };
  const provider = { async generate(request) {
    assert.equal(request.payload.administratorInstructions, message);
    assert.equal(request.payload.context.commandInstruction, command?.instruction);
    return { model: "test", output: {
      aiResponse: "Cleaned option A.", bodyImages: null, textEn: null, textVi: null,
      choices: [{ key: "A", value: "asset:clean.png" }],
    } };
  } } as Pick<CliAiProvider, "generate">;
  const result = await solveStaticQuestion(provider as CliAiProvider, {
    question, comment: message, context: { commandInstruction: command?.instruction }, imageAction: command?.imageAction,
  });
  assert.deepEqual(applyAiAnswer(question, result), { ...question, answer: { ...question.answer, choices: { A: "asset:clean.png" } } });
  const ignored = parseConversationImageRevision(question, "clean", {
    aiResponse: "Cleaned.", bodyImages: null, textEn: "Another question?", textVi: null, choices: [],
  }, "test");
  assert.deepEqual(applyAiAnswer(question, ignored), question);
});

test("keeps formula images from an ignored wording edit available for manual placement", () => {
  const question = { question_no: 24, text_en: "Compare 100 and 50.", text_vn: "So sánh 100 và 50.",
    image_datas: ["asset:existing.png"], answer: { type: "text_choice", correct: "A", choices: { A: "Same" } },
  };
  const result = parseConversationImageRevision(question, "re-extract", {
    aiResponse: "Extracted the formulas.", bodyImages: null,
    textEn: "Compare ![100](asset:hundred.png) and ![50](asset:fifty.png).",
    textVi: "So sánh ![100](asset:hundred.png) và ![50](asset:fifty.png).",
    choices: [{ key: "A", value: "Reworded ![Figure](asset:option.png)" }],
  }, "test");
  assert.deepEqual(result.availableImages, ["asset:hundred.png", "asset:fifty.png", "asset:option.png"]);
  assert.deepEqual(applyAiAnswer(question, result), question);
});
