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
    { path: "/answer", operation: "set", value: { choices: { A: "A", D: "D" }, correct: "D" }, reason: "Correct the key" },
  ]), /requires a non-empty \/explanation\/en patch/);
});

test("rejects a corrected answer whose static explanation still names the old choice", () => {
  assert.throws(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/answer", operation: "set", value: { choices: { A: "A", D: "D" }, correct: "D" }, reason: "Correct the key" },
    { path: "/explanation/en", operation: "set", value: "The mirrored cut-outs are shown in A.", reason: "Keep explanation" },
    { path: "/explanation/vi", operation: "set", value: "Các phần cắt đối xứng đúng như hình A.", reason: "Giữ lời giải" },
  ]), /must update its conclusion to the new correct choice D/);
});

test("accepts a coherent bilingual static answer correction", () => {
  assert.doesNotThrow(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/answer", operation: "set", value: { choices: { A: "A", D: "D" }, correct: "D" }, reason: "Correct the key" },
    { path: "/explanation/en", operation: "set", value: "The mirrored cut-outs are shown in D.", reason: "Update conclusion" },
    { path: "/explanation/vi", operation: "set", value: "Các phần cắt đối xứng đúng như hình D.", reason: "Cập nhật kết luận" },
  ]));
});

test("accepts a conclusion that names the value and the new letter", () => {
  const change = (letter: string) => [
    { path: "/answer", operation: "set" as const, value: { choices: { A: "A", D: "D" }, correct: "D" }, reason: "Correct the key" },
    { path: "/explanation/en", operation: "set" as const, value: `- Step.\n\nThe answer is 30 (${letter}).`, reason: "Update" },
    { path: "/explanation/vi", operation: "set" as const, value: `- Bước.\n\nĐáp án là 30 (${letter}).`, reason: "Update" },
  ];
  assert.doesNotThrow(() => validateStaticQuestionChanges(bilingualChoiceQuestion, change("D")));
  assert.throws(() => validateStaticQuestionChanges(bilingualChoiceQuestion, change("A")), /must update its conclusion/);
});

const fractionQuestion = {
  question_no: 13,
  text_en: "Find (2003 + 2003 + 2003 + 2003 + 2003) / (2003 + 2003 + 2003).",
  answer: { choices: { A: "2003", B: "1/3", C: "3", D: "5/3" }, correct: "D" },
  explanation: { en: "Five equal terms divided by three equal terms is 5/3." },
} as any;

test("rejects a partial answer-value correction when the correct letter is unchanged", () => {
  assert.throws(() => validateStaticQuestionChanges(fractionQuestion, [
    { path: "/text_en", operation: "set", value: "Find (2003 + 2003 + 2003 + 2003 + 2003) / (2003 + 2003).", reason: "Fix denominator" },
    { path: "/answer/choices/D", operation: "set", value: "5/2", reason: "Update choice D" },
  ]), /requires a complete \/answer set patch/);
});

test("accepts a complete consistent correction when the correct letter is unchanged", () => {
  assert.doesNotThrow(() => validateStaticQuestionChanges(fractionQuestion, [
    { path: "/text_en", operation: "set", value: "Find (2003 + 2003 + 2003 + 2003 + 2003) / (2003 + 2003).", reason: "Fix denominator" },
    { path: "/answer", operation: "set", value: { choices: { A: "2003", B: "1/2", C: "2", D: "5/2" }, correct: "D" }, reason: "Re-evaluate every choice" },
    { path: "/explanation/en", operation: "set", value: "Five equal terms divided by two equal terms is 5/2.", reason: "Update solution" },
  ]));
});

test("requires every supported wording locale when question wording changes", () => {
  assert.throws(() => validateStaticQuestionChanges(bilingualChoiceQuestion, [
    { path: "/text_en", operation: "set", value: "Which revised cut-out is correct?", reason: "Revise wording" },
    { path: "/answer", operation: "set", value: bilingualChoiceQuestion.answer, reason: "Verify answer" },
    { path: "/explanation/en", operation: "set", value: bilingualChoiceQuestion.explanation.en, reason: "Verify explanation" },
    { path: "/explanation/vi", operation: "set", value: bilingualChoiceQuestion.explanation.vi, reason: "Verify explanation" },
  ]), /requires a non-empty \/text_vn patch/);
});
