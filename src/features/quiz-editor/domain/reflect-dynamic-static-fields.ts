import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

const reflectableFields = [
  "category",
  "text_en",
  "text_vn",
  "image_datas",
  "answer",
  "explanation",
] as const;

/**
 * Copies original-parameter dynamic content into an unsaved static draft.
 * Field presence comes from the persisted static record, so reflection never
 * expands the static data contract with a new top-level content field.
 */
export function reflectDynamicIntoExistingStaticFields(
  persisted: ContestQuizQuestionRecord,
  draft: ContestQuizQuestionRecord,
  dynamic: Record<string, unknown>,
): ContestQuizQuestionRecord {
  const next = structuredClone(draft);
  const target = next as Record<string, unknown>;
  const source = dynamic;
  for (const field of reflectableFields) {
    if (persisted[field] === undefined || source[field] === undefined) continue;
    target[field] = structuredClone(source[field]);
  }
  return next;
}
