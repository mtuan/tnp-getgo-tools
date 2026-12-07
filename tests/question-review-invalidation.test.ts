import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { resetChangedQuestionReviewStages } from "../src/features/quiz-editor/domain/static-question-fields.js";

const record = {
  question_no: 5,
  text_en: "Which answer is correct?",
  text_vn: "Đáp án nào đúng?",
  answer: { type: "text_choice", correct: "A", choices: { A: "1", B: "2" } },
  explanation: { en: "The answer is 1.", vi: "Đáp án là 1." },
  advancedDynamic: {
    paramsGeneratorTs: "() => ({})",
    originParamsTs: "{}",
    questionGeneratorTs: "() => ({ answer: QB.answer.fixedChoice('A', ['1', '2']) })",
    explanationGeneratorTs: "() => ({ en: 'The answer is 1.' })",
  },
  reviewStages: { static: true, dynamic: true },
} as ContestQuizQuestionRecord;

test("static AI changes invalidate only Static review", () => {
  const next = structuredClone(record);
  next.answer = { ...record.answer, correct: "B" } as typeof record.answer;
  next.explanation = { en: "The answer is 2.", vi: "Đáp án là 2." };
  assert.deepEqual(resetChangedQuestionReviewStages(record, next).reviewStages, {
    static: false,
    dynamic: true,
  });
});

test("dynamic AI changes invalidate only Dynamic review", () => {
  const next = structuredClone(record);
  next.advancedDynamic!.questionGeneratorTs = "() => ({ answer: QB.answer.fixedChoice('B', ['1', '2']) })";
  assert.deepEqual(resetChangedQuestionReviewStages(record, next).reviewStages, {
    static: true,
    dynamic: false,
  });
});

test("combined AI changes invalidate both review targets", () => {
  const next = structuredClone(record);
  next.answer = { ...record.answer, correct: "B" } as typeof record.answer;
  next.advancedDynamic!.questionGeneratorTs = "() => ({ answer: QB.answer.fixedChoice('B', ['1', '2']) })";
  assert.deepEqual(resetChangedQuestionReviewStages(record, next).reviewStages, {
    static: false,
    dynamic: false,
  });
});
