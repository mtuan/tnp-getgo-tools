import assert from "node:assert/strict";
import test from "node:test";
import { applyStaticQuestionChanges } from "../src/features/quiz-editor/domain/apply-static-question-changes.js";

test("applies a static answer correction without changing dynamic code", () => {
  const question = { question_no: 1, answer: { choices: { D: "12", E: "14" }, correct: "E" },
    advancedDynamic: { paramsGeneratorTs: "params", questionGeneratorTs: "question",
      originParamsTs: "origin", explanationGeneratorTs: "explanation" } } as any;
  const changed = applyStaticQuestionChanges(question, [
    { path: "/answer/correct", operation: "set", value: "D", reason: "12 is correct" },
  ]);
  assert.equal(changed.answer.correct, "D");
  assert.equal(changed.advancedDynamic?.questionGeneratorTs, "question");
  assert.equal(question.answer.correct, "E");
});

test("rejects static patches targeting dynamic editor metadata", () => {
  assert.throws(() => applyStaticQuestionChanges({ question_no: 1 } as any, [
    { path: "/advancedDynamic/questionGeneratorTs", operation: "set", value: "changed", reason: "bad" },
  ]), /cannot be changed/);
});
