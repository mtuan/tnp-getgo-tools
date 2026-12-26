import assert from "node:assert/strict";
import test from "node:test";
import { toRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import { editInlineCorrectAnswer } from "../src/features/quiz-editor/domain/inline-correct-answer";

const runtime = (answer: Record<string, unknown>) =>
  toRuntimeQuizQuestion({ question_no: 6, text_en: "Find x.", answer } as unknown as Parameters<typeof toRuntimeQuizQuestion>[0]);

test("a fraction is stored as typed and the player gets a text field", () => {
  for (const original of [{ type: "input", correct: "2" }, { type: "input", correct: 2, inputType: "number" }, { type: "input", correct: "" }]) {
    const edited = editInlineCorrectAnswer(original, "1/3");
    assert.deepEqual(edited, { type: "input", correct: "1/3" });
    assert.equal(runtime(edited).inputType, "text");
    assert.equal(runtime(edited).correctAnswer, "1/3");
  }
});

test("a numeric answer keeps its settings", () => {
  const answer = { type: "input", correct: "2", inputType: "number", unit: "cm" };
  assert.deepEqual(editInlineCorrectAnswer(answer, "3.5"), { ...answer, correct: "3.5" });
});

test("editing one of several inputs updates the part and the parent list only", () => {
  const answer = { type: "multiple_input", correct: ["1", "2"], inputs: [
    { question_en: "a", correct: "1", inputType: "number" }, { question_en: "b", inputType: "number" },
  ] };
  const edited = editInlineCorrectAnswer(answer, "1/3", 1);
  assert.deepEqual(edited, { type: "multiple_input", correct: ["1", "1/3"], inputs: [
    { question_en: "a", correct: "1", inputType: "number" }, { question_en: "b", correct: "1/3" },
  ] });
  assert.deepEqual(runtime(edited).correctAnswers, ["1", "1/3"]);
});

test("a list of answers with a fraction is stored as text answers", () => {
  assert.deepEqual(editInlineCorrectAnswer({ type: "multiple_answer", correct: ["1"] }, ["1", "1/3"]),
    { type: "multiple_answer", correct: ["1", "1/3"], inputType: "text" });
});

test("values of variables stay as written and still give one input each", () => {
  const edited = editInlineCorrectAnswer({ type: "input", correct: "1" }, "a = 1, b = 2");
  assert.deepEqual(edited, { type: "input", correct: "a = 1, b = 2" });
  assert.deepEqual(runtime(edited).inputParts?.map(part => part.label), ["a =", "b ="]);
});
