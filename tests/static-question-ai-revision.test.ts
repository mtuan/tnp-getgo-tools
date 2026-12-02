import assert from "node:assert/strict";
import test from "node:test";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import type { CodexCliAiProvider } from "../src/features/ai/main/codex-cli-ai.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";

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
    return { model: "test", output: {
      correctChoice: "", correctValue: "11", explanation: { en: "English solution", vi: "Lời giải" },
      revision: { textEn: "Revised wording", textVi: "Đề bài", unit: "cm", choices: [] },
    } };
  } } as Pick<CodexCliAiProvider, "generate">;
  const result = await solveStaticQuestion(provider as CodexCliAiProvider, {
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
