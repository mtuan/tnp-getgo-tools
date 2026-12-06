import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

type ReviewHistoryEntry = NonNullable<ContestQuizQuestionRecord["staticReviewHistory"]>[number];

type StaticSnapshot = ReviewHistoryEntry["before"];

function managerSnapshot(record: ContestQuizQuestionRecord): StaticSnapshot {
  return {
    ...(record.category === undefined ? {} : { category: record.category }),
    text: {
      en: record.text_en as string | string[],
      ...(record.text_vn === undefined ? {} : { vi: record.text_vn as string | string[] }),
    },
    assets: [...((record.image_datas as string[] | undefined) ?? [])],
    answer: structuredClone((record.answer as Record<string, unknown> | undefined) ?? {}),
    ...(record.explanation === undefined
      ? {}
      : { explanation: structuredClone(record.explanation as StaticSnapshot["explanation"]) }),
    ...(record.solutions === undefined
      ? {}
      : { solutions: structuredClone(record.solutions as StaticSnapshot["solutions"]) }),
  };
}

function restorePath(target: Record<string, unknown>, source: Record<string, unknown>, path: string): void {
  const segments = path.split(".");
  const key = segments.pop();
  if (!key) return;
  let targetParent = target;
  let sourceParent = source;
  for (const segment of segments) {
    const targetChild = targetParent[segment];
    const sourceChild = sourceParent[segment];
    targetParent[segment] = targetChild && typeof targetChild === "object"
      ? structuredClone(targetChild)
      : {};
    targetParent = targetParent[segment] as Record<string, unknown>;
    sourceParent = sourceChild && typeof sourceChild === "object"
      ? sourceChild as Record<string, unknown>
      : {};
  }
  if (Object.prototype.hasOwnProperty.call(sourceParent, key))
    targetParent[key] = structuredClone(sourceParent[key]);
  else delete targetParent[key];
}

/** Restores only the selected fields from a static-review entry's before snapshot. */
export function undoStaticReviewFields(
  record: ContestQuizQuestionRecord,
  entry: ReviewHistoryEntry,
  paths: string[],
): ContestQuizQuestionRecord {
  const snapshot = managerSnapshot(record) as unknown as Record<string, unknown>;
  const before = entry.before as unknown as Record<string, unknown>;
  for (const path of paths) restorePath(snapshot, before, path);
  const restored = snapshot as unknown as StaticSnapshot;
  const next = structuredClone(record);
  if (restored.category === undefined) delete next.category;
  else next.category = restored.category;
  next.text_en = restored.text.en;
  if (restored.text.vi === undefined) delete next.text_vn;
  else next.text_vn = restored.text.vi;
  next.image_datas = restored.assets;
  next.answer = restored.answer;
  if (restored.explanation === undefined) delete next.explanation;
  else next.explanation = restored.explanation;
  if (restored.solutions === undefined) delete next.solutions;
  else next.solutions = restored.solutions;
  return next;
}
