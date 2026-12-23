import assert from "node:assert/strict";
import test from "node:test";
import { questionReviewCounts, reconcileQuestionReviewSummary } from "../src/features/topics/domain/content-v2-review-summary.js";
import { adjacentQuestionValue } from "../src/shared/ui/question-navigation";
import { readFileSync } from "node:fs";

test("one review update reconciles question, quiz, and topic totals without reloading", () => {
  const snapshot = {
    loadedAt: "before",
    contentV2: {
      topics: [{ id: "ecolier", questionCount: 20, staticReviewedQuestionCount: 10, dynamicReviewedQuestionCount: 8 }],
      quizzes: [{
        id: "2009", topicId: "ecolier", questionCount: 20, reviewedQuestionCount: 8,
        staticReviewedQuestionCount: 10, dynamicReviewedQuestionCount: 8,
      }],
      questions: [{ id: "q1", topicId: "ecolier", quizId: "2009", status: "pending" }],
    },
  } as any;
  const previous = {
    id: "q1", type: "competition-question", status: "pending",
    reviewStages: { static: false, dynamic: false }, assets: [],
  } as any;
  const saved = {
    ...previous, status: "pending", reviewStages: { static: true, dynamic: false },
  } as any;
  const next = reconcileQuestionReviewSummary(snapshot, "ecolier", "2009", previous, saved);
  assert.equal(next.contentV2.questions[0].status, "pending");
  assert.equal(next.contentV2.quizzes[0].staticReviewedQuestionCount, 11);
  assert.equal(next.contentV2.quizzes[0].dynamicReviewedQuestionCount, 8);
  assert.equal(next.contentV2.topics[0].staticReviewedQuestionCount, 11);
  assert.equal(next.contentV2.topics[0].dynamicReviewedQuestionCount, 8);
});

test("saving one question reconciles summaries without reloading its topic", () => {
  const source = readFileSync(
    new URL("../src/features/topics/pages/ContentV2QuizManager.tsx", import.meta.url),
    "utf8",
  );
  const savePath = source.slice(source.indexOf("saveQuizQuestion: async"), source.indexOf("markAllQuizQuestionsReviewed:"));
  assert.match(savePath, /reconcileQuestionReviewSummary/);
  assert.doesNotMatch(savePath, /reloadFromFiles/);
});

test("a question ignored when syncing is not counted, and its real review state comes back", () => {
  const question = { id: "q1", type: "competition-question", status: "reviewed", reviewStages: { static: true, dynamic: true }, assets: [] };
  const ignored = { ...question, syncIgnored: true };
  assert.deepEqual(questionReviewCounts(ignored as any), { static: 0, dynamic: 0, total: 0 });
  assert.deepEqual(questionReviewCounts(question as any), { static: 1, dynamic: 1, total: 1 });
  const counts = { questionCount: 30, reviewedQuestionCount: 30, staticReviewedQuestionCount: 30, dynamicReviewedQuestionCount: 30 };
  const snapshot = { contentV2: { topics: [{ id: "itmc", ...counts }], quizzes: [{ id: "2020", topicId: "itmc", ...counts }],
    questions: [{ id: "q1", topicId: "itmc", quizId: "2020", status: "reviewed" }] } } as any;
  const read = (view: any) => { const quiz = view.contentV2.quizzes[0]; return [quiz.questionCount, quiz.reviewedQuestionCount,
    quiz.staticReviewedQuestionCount, quiz.dynamicReviewedQuestionCount, view.contentV2.topics[0].questionCount, view.contentV2.questions[0].syncIgnored]; };
  const left = reconcileQuestionReviewSummary(snapshot, "itmc", "2020", question as any, ignored as any);
  assert.deepEqual(read(left), [29, 29, 29, 29, 29, true]);
  assert.deepEqual(read(reconcileQuestionReviewSummary(left, "itmc", "2020", ignored as any, question as any)), [30, 30, 30, 30, 30, undefined]);
});

test("moving to the next unreviewed question skips ignored ones", () => {
  const items = [{ value: "1", reviewed: true }, { value: "2", ignoredLabel: "Ignored" }, { value: "3" }];
  assert.equal(adjacentQuestionValue(items, "1", 1, true), "3");
  assert.equal(adjacentQuestionValue(items, "1", 1), "2");
});
