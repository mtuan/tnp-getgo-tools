import assert from "node:assert/strict";
import test from "node:test";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import { onDemandValidationPolicy, withOnDemandValidationPolicy } from "../src/features/ai/main/codex-cli-ai.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";
import { contextArtworkCommands, dynamicConversationCommands, findContextConversationCommand, findConversationCommand, staticRevisionInstruction } from "../src/features/ai/domain/conversation-commands.js";
import { setStaticAnswer } from "../src/features/ai/domain/set-static-answer.js";
import { parseConversationImageRevision } from "../src/features/ai/main/conversation-image-revision.js";

test("spawned AI work runs broad validation only when explicitly requested", () => {
  const prompt = withOnDemandValidationPolicy("Repair the selected image.");
  assert.match(prompt, /unless the administrator explicitly requests that exact check/);
  assert.match(prompt, /overrides automatic validation or completion checklists/);
  assert.match(prompt, /Do not probe a validation command with --help/);
  assert.equal(prompt.endsWith(onDemandValidationPolicy), true);
});

test("/use-table proposes a formatting-only draft and rejects changed scores", async () => {
  const question = {
    question_no: 22,
    text_en: "Results:\nBelgium VS Panama Belgium won 3 – 0\nWhat was the total?",
    answer: { type: "input", correct: "18" },
    explanation: { en: "Six wins at three points each." },
  };
  const formatted = "Results:\n\n<!-- table-border: none -->\n\n| --- | --- |\n| Belgium VS Panama | Belgium won 3 – 0 |\n\nWhat was the total?";
  let en: string | null = formatted;
  let reply: string | null = "";
  const provider = { generate: async request => {
    assert.equal(request.payload.task, "format-static-table");
    assert.deepEqual(request.payload.context, { sourceOnly: true });
    assert.equal(request.payload.question?.answer, undefined);
    return { model: "test", output: { reply, en, vi: null } };
  } } as CliAiProvider;
  const input = { question, formatTable: true, comment: "/use-table" };
  assert.ok(findContextConversationCommand(input.comment));
  const result = await solveStaticQuestion(provider, input);
  assert.equal(result.aiResponse, undefined);
  assert.deepEqual(applyAiAnswer(question, result), { ...question, text_en: formatted });
  en = formatted.replace("3 – 0", "4 – 0");
  await assert.rejects(solveStaticQuestion(provider, input), /changed the question content/);
  en = null;
  reply = null;
  assert.deepEqual(applyAiAnswer(question, await solveStaticQuestion(provider, input)), question);
});

test("only an answer check asks for a doubt", async () => {
  const question = { question_no: 1, text_en: "2 + 5?", answer: { type: "input" } };
  const requests: Array<{ systemPrompt: string; payload: { context?: Record<string, unknown> }; outputSchema: { required: string[]; properties: Record<string, unknown> } }> = [];
  const provider = { generate: async request => {
    requests.push(request as unknown as typeof requests[number]);
    return { model: "test", output: { aiResponse: "", correctChoice: "", correctValue: "7", doubt: " Unclear figure ", explanation: { en: "The answer is 7.", vi: "Đáp án là 7." } } };
  } } as CliAiProvider;
  assert.equal((await solveStaticQuestion(provider, { question, context: { sourceOnly: true } })).doubt, undefined);
  assert.equal((await solveStaticQuestion(provider, { question, context: { sourceOnly: true, answerCheck: true } })).doubt, "Unclear figure");
  const [plain, check] = requests;
  assert.doesNotMatch(JSON.stringify(plain), /doubt/i);
  assert.ok(check.outputSchema.required.includes("doubt") && "doubt" in check.outputSchema.properties);
  // Codex writes the fields in the order of the properties, Claude Code in the order they are required.
  const order = ["explanation", "correctValue", "correctChoice", "doubt", "aiResponse"];
  assert.deepEqual([Object.keys(check.outputSchema.properties), check.outputSchema.required], [order, order]);
  assert.deepEqual(Object.keys(plain.outputSchema.properties).slice(0, 3), ["aiResponse", "correctChoice", "correctValue"]);
  assert.match(check.systemPrompt, /leave it empty only when you are certain\.$/);
  assert.deepEqual(check.payload.context, plain.payload.context);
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
  assert.match(command?.instruction ?? "", /even when the stored explanations are correct/);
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
  assert.equal(draft.text_en, "Original wording");
  assert.match(result.aiResponse ?? "", /question text was kept/);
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

test("context passages can combine their body artwork without adding answers or explanations", async () => {
  const question = {
    question_no: 4.5, kind: "context" as const, contextId: "ctx-pictogram",
    text_en: "Use the pictogram.", text_vn: "Dùng biểu đồ tranh.",
    image_datas: ["asset:left.png", "asset:right.png"], answer: {},
  };
  const command = findContextConversationCommand("/combine-question-image Keep the diagram labels.")!;
  assert.equal(command.imageAction, "combine-body");
  assert.deepEqual(contextArtworkCommands.map(item => item.imageAction), ["combine-body", "re-extract", "clean"]);
  assert.equal(findContextConversationCommand("/set-answer A"), undefined);
  const provider = { generate: async request => {
    assert.equal(request.payload.task, "combine-body");
    return { model: "test", output: { aiResponse: "Combined the artwork.",
      bodyImages: ["asset:combined.png"], textEn: null, textVi: null, choices: [] } };
  } } as CliAiProvider;
  const result = await solveStaticQuestion(provider, { question, imageAction: command.imageAction });
  assert.deepEqual(applyAiAnswer(question, result), { ...question, image_datas: ["asset:combined.png"] });
  assert.throws(() => applyAiAnswer(question, { ...result, imageRevision: undefined }), /Only body artwork/);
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

test("/latex formats Static text while preserving grading data and artwork", async () => {
  const question = {
    question_no: 2,
    text_en: ["Find 3^2.", "![Figure](asset:diagram.png)"],
    text_vn: "Tính 3^2.",
    answer: { type: "text_choice", correct: "A", choices: { A: "3 × 3", B: 8, C: "asset:figure.png" } },
    explanation: { en: "Since 3^2 = 9.", images: ["asset:solution.png"] },
    image_datas: ["asset:diagram.png"],
  };
  const original = structuredClone(question);
  const edits = [
    { id: "text_en.0", text: "Find $3^2$." },
    { id: "text_vn", text: "Tính $3^2$." },
    { id: "choices.A", text: "$3 \\times 3$" },
    { id: "explanation.en", text: "Since $3^2 = 9$." },
  ];
  const provider = { generate: async request => {
    assert.equal(request.payload.task, "format-static-latex");
    assert.deepEqual(request.payload.context, { sourceOnly: true });
    assert.equal(request.payload.question?.answer, undefined);
    return { model: "test", output: { reply: "", edits } };
  } } as CliAiProvider;
  const input = { question, formatLatex: true, comment: "/latex" };
  assert.ok(findConversationCommand(input.comment));
  assert.ok(findContextConversationCommand(input.comment));
  const result = await solveStaticQuestion(provider, input);
  assert.deepEqual(applyAiAnswer(question, result), {
    ...original,
    text_en: [edits[0].text, original.text_en[1]],
    text_vn: edits[1].text,
    answer: { ...original.answer, choices: { ...original.answer.choices, A: edits[2].text } },
    explanation: { ...original.explanation, en: edits[3].text },
  });
  assert.deepEqual(question, original);
  edits.push({ id: "text_en.1", text: "$3^2$" });
  const refused = await solveStaticQuestion(provider, input);
  assert.equal(refused.latexRevision?.some(edit => edit.id === "text_en.1"), true);
  assert.deepEqual(refused.latexImages, { body: [] });
  edits.splice(0, edits.length, { id: "answer.correct", text: "$B$" });
  await assert.rejects(solveStaticQuestion(provider, input), /invalid or duplicate field/);
  edits.length = 0;
  assert.deepEqual((await solveStaticQuestion(provider, input)).latexRevision, []);
});

test("a proposal missing one explanation language is requested again instead of being dropped", async () => {
  const question = { question_no: 6, text_en: "", answer: { type: "input", correct: "" } };
  const revision = { bodyImages: null, textEn: "How many?", textVi: "Bao nhiêu?", unit: "", choices: [] };
  const output = (en: string, vi: string) => ({ aiResponse: "Proposed.", revision, correctChoice: "", correctValue: "3", explanation: { en, vi } });
  const instructions: string[] = [];
  let outputs = [output("- Step.", ""), output("- Step.", "- Bước.")];
  const provider = { generate: async request => {
    instructions.push(String(request.payload.administratorInstructions));
    return { model: "test", output: outputs.shift() };
  } } as CliAiProvider;
  const input = { question, revisionInstruction: "/fix-static" };
  const result = await solveStaticQuestion(provider, input);
  assert.equal(result.correctValue, "3");
  assert.equal(result.explanation.vi, "- Bước.");
  assert.equal(result.answerOnly, undefined);
  assert.match(instructions[1]!, /^\/fix-static\n\nYour previous proposal was discarded/);
  outputs = [output("- Step.", ""), output("- Step.", "")];
  await assert.rejects(solveStaticQuestion(provider, input), /only one of the English and Vietnamese/);
  outputs = [output("", "")];
  assert.equal((await solveStaticQuestion(provider, input)).verdict, "needs_review");
});
