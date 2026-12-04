import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

const staticQuestionFields = [
  "category", "text_en", "text_vn", "image_datas", "answer", "explanation", "source", "solutions", "feedback",
] as const;

/** Copies only fields owned by the static-question editor. */
export function mergeStaticQuestionFields(
  target: ContestQuizQuestionRecord,
  source: ContestQuizQuestionRecord,
): ContestQuizQuestionRecord {
  const next = structuredClone(target) as Record<string, unknown>;
  const values = source as unknown as Record<string, unknown>;
  for (const field of staticQuestionFields) {
    if (Object.hasOwn(values, field)) next[field] = structuredClone(values[field]);
    else delete next[field];
  }
  return next as unknown as ContestQuizQuestionRecord;
}
