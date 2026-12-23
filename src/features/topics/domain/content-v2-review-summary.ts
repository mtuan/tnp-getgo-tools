import type { ContentV2Question } from "./content-v2.js";
import { isContextQuestion } from "./shared-context.js";
import type { RepositoryViewData } from "../../../shared/domain/models.js";

type ReviewCounts = { static: number; dynamic: number; total: number };

export function questionReviewCounts(question: ContentV2Question): ReviewCounts {
  if (question.type !== "competition-question") {
    const reviewed = question.status === "reviewed" ? 1 : 0;
    return { static: reviewed, dynamic: reviewed, total: 1 };
  }
  // A question left out of the sync is neither reviewed nor waiting for review.
  if (question.syncIgnored) return { static: 0, dynamic: 0, total: 0 };
  return {
    static: (question.reviewStages?.static ?? question.status === "reviewed") ? 1 : 0,
    // A shared context passage has no dynamic version, so it counts as reviewed for Dynamic.
    dynamic: (isContextQuestion(question) || (question.reviewStages?.dynamic ?? question.status === "reviewed")) ? 1 : 0,
    total: 1,
  };
}

const changedBy = (before: ReviewCounts, after: ReviewCounts, key: keyof ReviewCounts) =>
  after[key] - before[key];

const isIgnored = (question: ContentV2Question) => question.type === "competition-question" && question.syncIgnored === true;
const countsAsReviewed = (question: ContentV2Question) => question.status === "reviewed" && !isIgnored(question) ? 1 : 0;

/** Reconciles one saved question into its question, quiz, and topic summaries without a route reload. */
export function reconcileQuestionReviewSummary(
  snapshot: RepositoryViewData,
  topicId: string,
  quizId: string,
  previous: ContentV2Question,
  saved: ContentV2Question,
): RepositoryViewData {
  const before = questionReviewCounts(previous);
  const after = questionReviewCounts(saved);
  const staticDelta = changedBy(before, after, "static");
  const dynamicDelta = changedBy(before, after, "dynamic");
  const totalDelta = changedBy(before, after, "total");
  const reviewedDelta = countsAsReviewed(saved) - countsAsReviewed(previous);
  return {
    ...snapshot,
    loadedAt: new Date().toISOString(),
    contentV2: {
      ...snapshot.contentV2,
      questions: snapshot.contentV2.questions.map((question) =>
        question.topicId === topicId && question.quizId === quizId && question.id === saved.id
          ? {
              ...question,
              src: saved.src,
              status: saved.status,
              localHash: "local-files-changed",
              ...(saved.type === "competition-question" ? {
                category: saved.category,
                hasImages: saved.assets.length > 0,
                dynamic: Boolean(saved.dynamic),
                syncIgnored: saved.syncIgnored,
              } : {}),
            }
          : question,
      ),
      quizzes: snapshot.contentV2.quizzes.map((quiz) =>
        quiz.topicId === topicId && quiz.id === quizId
          ? {
              ...quiz,
              localHash: "local-files-changed",
              publishedHash: null,
              publishedAt: null,
              publishStateDirty: true,
              questionCount: Math.max(0, quiz.questionCount + totalDelta),
              reviewedQuestionCount: Math.max(0, quiz.reviewedQuestionCount + reviewedDelta),
              staticReviewedQuestionCount: Math.max(0, (quiz.staticReviewedQuestionCount ?? quiz.reviewedQuestionCount) + staticDelta),
              dynamicReviewedQuestionCount: Math.max(0, (quiz.dynamicReviewedQuestionCount ?? quiz.reviewedQuestionCount) + dynamicDelta),
            }
          : quiz,
      ),
      topics: snapshot.contentV2.topics.map((topic) =>
        topic.id === topicId
          ? {
              ...topic,
              ...(topic.questionCount === undefined ? {} : { questionCount: Math.max(0, topic.questionCount + totalDelta) }),
              staticReviewedQuestionCount: Math.max(0, (topic.staticReviewedQuestionCount ?? 0) + staticDelta),
              dynamicReviewedQuestionCount: Math.max(0, (topic.dynamicReviewedQuestionCount ?? 0) + dynamicDelta),
            }
          : topic,
      ),
    },
  };
}
