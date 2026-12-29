import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";

// A PDF import writes `image:<element id>` where a figure sits inside text,
// for example `+ for image:p1-image-4 and × for image:p1-image-8`. The import
// turns these into Markdown images in the prompt, but a marker inside a choice,
// or one left by an interrupted import, stays raw and shows as text. The id
// names the extracted file: p1-image-4 is page-001-image-004.png and
// p6-figure-ab12 is page-006-figure-ab12.png.
const MARKER = /(?<![\w(/:-])image:(p\d+-[a-z0-9_-]*[a-z0-9])(?![\w-])/giu;

export function sourceImageStem(id: string): string | undefined {
  const match = /^p(\d+)-(.+)$/iu.exec(id);
  if (!match) return undefined;
  const rest = match[2]!.replace(/-(\d{1,2})$/u, (_m, number: string) => `-${number.padStart(3, "0")}`);
  return `page-${match[1]!.padStart(3, "0")}-${rest}`.toLowerCase();
}

const withoutExtension = (value: string) => value.replace(/\.[a-z0-9]+$/iu, "").toLowerCase();

function referencesIn(value: unknown, found: string[]) {
  if (typeof value === "string") {
    for (const match of value.matchAll(/asset:[^\s)"']+/gu)) found.push(match[0]);
  } else if (Array.isArray(value)) value.forEach(item => referencesIn(item, found));
  else if (value && typeof value === "object") Object.values(value).forEach(item => referencesIn(item, found));
  return found;
}

export type SourceImageMarkerRepair = { resolved: number; unresolved: string[] };

/**
 * Turn raw `image:<element id>` markers into Markdown images. A marker uses the
 * question's own reference to that file when it has one (keeping its size),
 * else the quiz asset of that name. Markers with no matching file stay as they
 * are, so the reviewer still sees them.
 */
export function resolveSourceImageMarkers(record: ContestQuizQuestionRecord, assets: Iterable<string> = []) {
  const counts: SourceImageMarkerRepair = { resolved: 0, unresolved: [] };
  const known = new Map<string, string>();
  for (const reference of referencesIn([record.image_datas, record.text_en, record.text_vn, record.answer, record.explanation], [])) {
    const key = withoutExtension(imageAssetPath(reference));
    if (!known.has(key)) known.set(key, reference);
  }
  for (const asset of assets) {
    const key = withoutExtension(asset);
    if (!known.has(key)) known.set(key, `asset:${asset}`);
  }
  const resolve = (value: unknown, alt: string) => typeof value !== "string" || !value.includes("image:") ? value
    : value.replace(MARKER, (marker, id: string) => {
      const stem = sourceImageStem(id);
      const reference = stem ? known.get(stem) : undefined;
      if (!reference) { counts.unresolved.push(id); return marker; }
      counts.resolved += 1;
      return `![${alt}](${reference})`;
    });
  const draft: ContestQuizQuestionRecord = structuredClone(record);
  draft.text_en = resolve(draft.text_en, "Figure") as typeof draft.text_en;
  draft.text_vn = resolve(draft.text_vn, "Hình") as typeof draft.text_vn;
  const answer = draft.answer as { choices?: Record<string, unknown>; choices_vn?: Record<string, unknown> } | undefined;
  if (answer?.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)) {
    answer.choices = Object.fromEntries(Object.entries(answer.choices).map(([label, value]) => [label, resolve(value, "Figure")]));
  }
  if (answer?.choices_vn && typeof answer.choices_vn === "object" && !Array.isArray(answer.choices_vn)) {
    answer.choices_vn = Object.fromEntries(Object.entries(answer.choices_vn).map(([label, value]) => [label, resolve(value, "Hình")]));
  }
  if (draft.explanation && typeof draft.explanation === "object" && !Array.isArray(draft.explanation)) {
    const explanation = draft.explanation as Record<string, unknown>;
    if ("en" in explanation) explanation.en = resolve(explanation.en, "Figure");
    if ("vi" in explanation) explanation.vi = resolve(explanation.vi, "Hình");
  }
  return { draft: counts.resolved ? draft : record, ...counts };
}
