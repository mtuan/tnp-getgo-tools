import assert from "node:assert/strict";
import test from "node:test";
import { applyStaticQuestionChanges, validateStaticQuestionChanges } from "../src/features/quiz-editor/domain/apply-static-question-changes.js";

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

const bilingualChoiceQuestion = {
  question_no: 6,
  text_en: "Which cut-out is correct?",
  text_vn: "Hình cắt nào đúng?",
  answer: { choices: { A: "A", D: "D" }, correct: "A" },
  explanation: {
    en: "The mirrored cut-outs are shown in A.",
    vi: "Các phần cắt đối xứng đúng như hình A.",
  },
} as any;

test("requires every supported static explanation when changing the correct choice", () => {
  assert.throws(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/answer/correct", operation: "set", value: "D", reason: "Correct the key" },
  ]), /requires a non-empty \/explanation\/en patch/);
});

test("rejects a corrected answer whose static explanation still names the old choice", () => {
  assert.throws(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/answer/correct", operation: "set", value: "D", reason: "Correct the key" },
    { path: "/explanation/en", operation: "set", value: "The mirrored cut-outs are shown in A.", reason: "Keep explanation" },
    { path: "/explanation/vi", operation: "set", value: "Các phần cắt đối xứng đúng như hình A.", reason: "Giữ lời giải" },
  ]), /must update its conclusion to the new correct choice D/);
});

test("accepts a coherent bilingual static answer correction", () => {
  assert.doesNotThrow(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/answer/correct", operation: "set", value: "D", reason: "Correct the key" },
    { path: "/explanation/en", operation: "set", value: "The mirrored cut-outs are shown in D.", reason: "Update conclusion" },
    { path: "/explanation/vi", operation: "set", value: "Các phần cắt đối xứng đúng như hình D.", reason: "Cập nhật kết luận" },
  ]));
});
