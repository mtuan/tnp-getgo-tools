import assert from "node:assert/strict";
import test from "node:test";
import { editInlineCorrectAnswer } from "../src/features/quiz-editor/domain/inline-correct-answer";
import { questionContentMatches } from "../src/features/quiz-editor/domain/question-comparison";
import { displayQuestionValue } from "../src/features/quiz-editor/domain/question-value-display";

test("an answer given by label is shown and edited as one line", () => {
  assert.equal(displayQuestionValue({ a: "11", b: "12" }), "a) 11; b) 12");
  assert.deepEqual(editInlineCorrectAnswer({ type: "input", correct: { a: "11", b: "12" } }, "a) 11; b) 13"),
    { type: "input", correct: { a: "11", b: "13" } });
  assert.deepEqual(editInlineCorrectAnswer({ type: "input", correct: { a: "11", b: "12" } }, "15"), { type: "input", correct: "15" });
  assert.deepEqual(editInlineCorrectAnswer({ type: "input", correct: "", inputType: "number" }, "cột: 3, hàng: 1"), { type: "input", correct: "cột: 3, hàng: 1" });
});

test("static and dynamic answers match however the labelled answer is written", () => {
  const question = (correct: string | Record<string, string>) => ({ text_en: "a) One? b) Two?", answer: { type: "input", correct } });
  const same = (value: string | Record<string, string>) => questionContentMatches(question({ a: "11", b: "12" }), question(value), (_answer, choice) => choice);
  for (const value of ["11, 12", "a) 11; b) 12", { a: "11", b: "12" }]) assert.equal(same(value), true);
  assert.equal(same("12, 11"), false);
});
