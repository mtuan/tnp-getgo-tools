import type {
  CompetitionStaticReviewSnapshot,
  CompetitionQuestionV2,
} from "./content-v2.js";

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
): CompetitionQuestionV2 {
  if (!existing) return next;
  const before = staticReviewSnapshot(existing);
  const after = staticReviewSnapshot(next);
  const history = existing.staticReviewHistory ?? [];
  if (JSON.stringify(before) === JSON.stringify(after)) {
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
    reviewStages: {
      static: false,
      dynamic: next.reviewStages?.dynamic ?? false,
    },
    staticReviewHistory: [
      ...history,
      {
        id: `static-${changedAt}-${history.length + 1}`,
        changedAt,
        before,
        after,
      },
    ],
  };
}
