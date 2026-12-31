import type {
  CompetitionStaticReviewSnapshot,
  CompetitionQuestionV2,
} from "./content-v2.js";
import { contentValuesEqual, preserveUnchangedValueTypes } from "../../quiz-editor/domain/question-comparison.js";

export type StaticReviewHistoryEntry = NonNullable<CompetitionQuestionV2["staticReviewHistory"]>[number];

export function staticReviewSnapshot(
  question: CompetitionQuestionV2,
): CompetitionStaticReviewSnapshot {
  return {
    ...(question.category === undefined ? {} : { category: question.category }),
    text: structuredClone(question.text),
    assets: [...question.assets],
    answer: structuredClone(question.answer),
    ...(question.explanation === undefined
      ? {}
      : { explanation: structuredClone(question.explanation) }),
    ...(question.solutions === undefined
      ? {}
      : { solutions: structuredClone(question.solutions) }),
  };
}

export function appendStaticReviewHistory(
  existing: CompetitionQuestionV2 | null,
  next: CompetitionQuestionV2,
  changedAt = new Date().toISOString(),
  /** The change leaves the review status as it was, such as an added translation. */
  keepReview = false,
): CompetitionQuestionV2 {
  if (!existing) return next;
  const before = staticReviewSnapshot(existing);
  const history = existing.staticReviewHistory ?? [];
  // Keep a value's stored type when it didn't really change (70 stays 70, not "70").
  next = {
    ...next,
    text: preserveUnchangedValueTypes(next.text, existing.text),
    assets: preserveUnchangedValueTypes(next.assets, existing.assets),
    answer: preserveUnchangedValueTypes(next.answer, existing.answer),
    ...(next.explanation === undefined ? {} : { explanation: preserveUnchangedValueTypes(next.explanation, existing.explanation) }),
  };
  const after = staticReviewSnapshot(next);
  if (contentValuesEqual(before, after)) {
    if (!next.reviewStages?.static || !history.some(entry => !entry.reviewedAt)) return next;
    return {
      ...next,
      staticReviewHistory: history.map(entry => entry.reviewedAt
        ? entry
        : { ...entry, reviewedAt: changedAt }),
    };
  }
  return {
    ...next,
    ...(keepReview ? { status: existing.status, reviewStages: existing.reviewStages } : { reviewStages: {
      static: false,
      dynamic: next.reviewStages?.dynamic ?? false,
    } }),
    staticReviewHistory: [
      ...history,
      {
        id: `static-${changedAt}-${history.length + 1}`,
        changedAt,
        before,
        after,
        // A question that stays reviewed has no change waiting for review.
        ...(keepReview && existing.reviewStages?.static ? { reviewedAt: changedAt } : {}),
      },
    ],
  };
}
