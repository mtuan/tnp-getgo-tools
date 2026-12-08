import assert from "node:assert/strict";
import test from "node:test";
import { reconcileQuestionReviewSummary } from "../src/features/topics/domain/content-v2-review-summary.js";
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
