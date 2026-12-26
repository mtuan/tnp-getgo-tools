import assert from "node:assert/strict";
import test from "node:test";
import { createQuizReviewSaveActions } from "../src/features/topics/pages/quiz-manager/quiz-review-save-actions.js";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import en from "../src/shared/localization/en.json" with { type: "json" };

const shown = { question_no: 2, text_en: "1 + 1?", answer: { type: "input", correct: "2" }, explanation: { en: "Add.", vi: "Cộng." },
  reviewStages: { static: false, dynamic: true } } as unknown as ContestQuizQuestionRecord;

function setup(stored: ContestQuizQuestionRecord) {
  const saved: ContestQuizQuestionRecord[] = [];
  const reconciled: ContestQuizQuestionRecord[] = [];
  const toasts: Array<{ title: string; description: string; variant?: string }> = [];
  const actions = createQuizReviewSaveActions({ manifestPath: "quiz.json", locale: "en", copy: en.quizCompare,
    toast: { show: toast => { toasts.push(toast); } }, loadQuestions: async () => [stored],
    saveQuestion: async (_path, record) => { saved.push(record); return record; }, reconcile: record => { reconciled.push(record); } });
  return { actions, saved, reconciled, toasts };
}

test("marking the shown question reviews static only and keeps other changes saved meanwhile", async () => {
  // Same content in another field order, with a note added elsewhere.
  const stored = { ...shown, answer: { correct: "2", type: "input" }, aiInstruction: "New note" } as unknown as ContestQuizQuestionRecord;
  const { actions, saved, reconciled } = setup(stored);
  await actions.toggleStaticReviewedAsShown(shown);
  assert.deepEqual([saved[0].reviewStages, saved[0].status, saved[0].aiInstruction], [{ static: true, dynamic: true }, "verified", "New note"]);
  assert.deepEqual(reconciled, saved);
  await actions.toggleStaticReviewedAsShown(saved[0]);
  assert.deepEqual(saved[1].reviewStages, { static: false, dynamic: true });
  assert.notEqual(saved[1].status, "verified");
});

test("a question changed meanwhile is shown, not reviewed", async () => {
  const stored = { ...shown, answer: { type: "input", correct: "3" } } as unknown as ContestQuizQuestionRecord;
  const { actions, saved, reconciled, toasts } = setup(stored);
  await assert.rejects(actions.toggleStaticReviewedAsShown(shown));
  assert.deepEqual([saved, reconciled], [[], [stored]]);
  assert.deepEqual(toasts.map(toast => [toast.title, toast.variant]), [[en.quizCompare.reviewUpdateFailed, "error"]]);
});
