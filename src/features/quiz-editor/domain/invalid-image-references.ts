import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

// Image references that can never load in a quiz: absolute filesystem paths
// and file: URLs, such as the temporary `.getgo-pdf-import-checkpoints/...`
// paths a PDF import can leave behind. Relative, asset:, data: and web images
// are left alone.
const MARKDOWN_IMAGE = /!\[([^\]\r\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"\r\n]*")?\s*\)/gu;
const isFilesystemPath = (value: string) =>
  /^(?:file:|\/|~\/|[A-Za-z]:[\\/]|\\\\)/u.test(value) || value.includes(".getgo-pdf-import-checkpoints");

// Run-time state and generated output, not authored content.
const SKIPPED_KEYS = new Set(["compiledJs", "aiResponse", "aiFixHistory", "dynamicValidation"]);

export type InvalidImageRepair = { rewritten: number; removed: number };

function decoded(value: string) {
  try { return decodeURIComponent(value.replace(/^file:\/\//u, "")); } catch { return value; }
}

/** The quiz asset a filesystem path points at, when the quiz has a file of that name. */
export function matchingQuizAsset(reference: string, assets: ReadonlySet<string>): string | undefined {
  const normalized = decoded(reference).replace(/\\/gu, "/");
  const afterAssets = normalized.match(/\/assets\/(.+)$/u)?.[1];
  if (afterAssets && assets.has(afterAssets)) return afterAssets;
  const name = normalized.split("/").at(-1);
  return name && assets.has(name) ? name : undefined;
}

export function repairInvalidImageText(value: string, assets: ReadonlySet<string>, counts: InvalidImageRepair): string {
  if (!value.includes("](")) return value;
  return value.replace(MARKDOWN_IMAGE, (match, alt: string, target: string) => {
    if (!isFilesystemPath(target)) return match;
    const asset = matchingQuizAsset(target, assets);
    if (asset) { counts.rewritten += 1; return `![${alt}](asset:${asset})`; }
    counts.removed += 1;
    return "";
  });
}

function repairValue(value: unknown, assets: ReadonlySet<string>, counts: InvalidImageRepair, inList = false): unknown {
  if (typeof value === "string") {
    // A gallery entry that is itself a filesystem path.
    if (inList && isFilesystemPath(value.trim())) {
      const asset = matchingQuizAsset(value.trim(), assets);
      if (asset) { counts.rewritten += 1; return `asset:${asset}`; }
      counts.removed += 1;
      return undefined;
    }
    return repairInvalidImageText(value, assets, counts);
  }
  if (Array.isArray(value)) {
    const next = value.map(item => repairValue(item, assets, counts, true));
    return next.some((item, index) => item !== value[index]) ? next.filter(item => item !== undefined) : value;
  }
  if (!value || typeof value !== "object") return value;
  let changed = false;
  const next = Object.fromEntries(Object.entries(value).map(([key, child]) => {
    if (SKIPPED_KEYS.has(key)) return [key, child];
    // The generator source repeats what the prompt shows: repair it without counting it twice.
    const repaired = repairValue(child, assets, key === "advancedDynamic" ? { rewritten: 0, removed: 0 } : counts);
    if (repaired !== child) changed = true;
    return [key, repaired];
  }));
  return changed ? next : value;
}

/**
 * Point filesystem image paths at the quiz asset of the same name, or remove
 * them when the quiz has no such asset. Covers every language, the prompt,
 * choices, answers, explanations, image lists and the dynamic generator source.
 */
export function repairInvalidImageReferences(record: ContestQuizQuestionRecord, assets: Iterable<string>) {
  const counts: InvalidImageRepair = { rewritten: 0, removed: 0 };
  const draft = repairValue(record, new Set(assets), counts) as ContestQuizQuestionRecord;
  return { draft, ...counts };
}
