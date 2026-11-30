import assert from "node:assert/strict";
import test from "node:test";
import { inputCorrectFieldType } from "../src/features/quiz-editor/domain/input-answer-field";
import { normalizeLegacyMultipleAnswer } from "../src/features/quiz-editor/domain/legacy-multiple-answer";

test("numeric input answers preserve a legacy semicolon-delimited value", () => {
  assert.equal(inputCorrectFieldType({
    type: "input",
    inputType: "number",
    correct: "2; 4; 5; 7; 9",
  }), "text");
});

test("numeric input answers keep a number control for numeric values", () => {
  assert.equal(inputCorrectFieldType({
    type: "input",
    inputType: "number",
    correct: 42,
  }), "number");
});

test("legacy semicolon-delimited numeric answers become multiple answers", () => {
  assert.deepEqual(normalizeLegacyMultipleAnswer({
    type: "input",
    inputType: "number",
    correct: "2; 4; 5; 7; 9",
    solutionRequired: true,
  }), {
    type: "multiple_answer",
    inputType: "number",
    correct: ["2", "4", "5", "7", "9"],
    solutionRequired: true,
  });
});

test("semicolon-delimited text answers are not reclassified", () => {
  const answer = { type: "input", inputType: "text", correct: "red; blue" };
  assert.equal(normalizeLegacyMultipleAnswer(answer), answer);
});
