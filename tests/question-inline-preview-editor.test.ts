import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models";
import { withTrailingEmptyInlineChoice } from "../src/features/quiz-editor/domain/inline-choice-editor";

const record = (choices: Record<string, unknown>): ContestQuizQuestionRecord => ({
  question_no: 17,
  text_en: "Choose one.",
  answer: { type: "choice", correct: "A", choices },
});

test("inline choice editing always exposes one empty option at the end", () => {
  const original = record({ A: "First", B: "Second" });
  const prepared = withTrailingEmptyInlineChoice(original);

  assert.deepEqual(prepared.answer?.choices, { A: "First", B: "Second", C: "" });
  assert.deepEqual(original.answer?.choices, { A: "First", B: "Second" });
  assert.equal(withTrailingEmptyInlineChoice(prepared), prepared);
});

test("inline choice editing appends after the highest existing alphabetic label", () => {
  const prepared = withTrailingEmptyInlineChoice(record({ A: "First", C: "Third" }));
  assert.deepEqual(prepared.answer?.choices, { A: "First", C: "Third", D: "" });
});

test("inline editing does not turn input answers into choices", () => {
  const input: ContestQuizQuestionRecord = {
    question_no: 17,
    text_en: "Enter a number.",
    answer: { type: "input", correct: 12 },
  };
  assert.equal(withTrailingEmptyInlineChoice(input), input);
});
