import { formatImageAssetReference } from "../../../shared/domain/image-asset-reference.js";

export type ScanRegion = { page: number; bbox: number[]; choice: string };

export function sourceDisplayReference(filename: string, element: { bbox?: number[] }) {
  const bounds = element.bbox;
  return formatImageAssetReference({ path: filename, ...(bounds ? { customSize: true,
    width: Math.round((bounds[2] - bounds[0]) * 4 / 3), height: Math.round((bounds[3] - bounds[1]) * 4 / 3) } : {}) });
}

export function addImportWarning<T extends object>(warnings: WeakMap<T, string[]>, row: T, message: string) {
  warnings.set(row, [...(warnings.get(row) ?? []), message]);
}

export function collectValidScanRegions<T extends { number: number; choices: string[]; elementIds: string[]; scanFigures: ScanRegion[] }>(
  questions: T[], scannedPages: Array<{ id: string; page?: number }>, hasVerifiedCrop: (number: number, choice: string) => boolean,
  warnings: WeakMap<T, string[]>,
) {
  const owners = new Map<string, string>();
  const regions: Array<ScanRegion & { key: string }> = [];
  for (const row of questions) for (const [index, region] of (row.scanFigures ?? []).entries()) {
    if (hasVerifiedCrop(row.number, region.choice)) continue;
    const choiceIndex = /^[A-Z]$/.test(region.choice) ? region.choice.charCodeAt(0) - 65 : -1;
    const validChoice = region.choice === "" || choiceIndex >= 0 && choiceIndex < row.choices.length;
    if (!validChoice || region.bbox.length !== 4 || !region.bbox.every(Number.isFinite)
      || !scannedPages.some(page => page.page === region.page && row.elementIds.includes(page.id))) {
      addImportWarning(warnings, row, `Invalid scan figure mapping for ${region.choice || "body"}; the draft was saved without that crop.`);
      continue;
    }
    const signature = JSON.stringify([region.page, region.bbox]);
    const owner = `Q${row.number} ${region.choice || "body"}`;
    const previous = owners.get(signature);
    if (previous) {
      addImportWarning(warnings, row, `Scan region duplicates ${previous}; ${owner} was saved without that crop.`);
      continue;
    }
    owners.set(signature, owner);
    regions.push({ ...region, key: `q${row.number}-scan-${index}` });
  }
  return regions;
}

export function importFeedbackIssues(warnings: string[], correct: string) {
  const questionWarnings = warnings.filter(message => !/source answer unavailable|answer.*uncertain/i.test(message));
  return [...new Set([
    ...(warnings.some(message => /image|figure|crop|artwork/i.test(message)) ? ["missing-image" as const] : []),
    ...(questionWarnings.length ? ["wrong-question" as const] : []),
    ...(!correct ? ["wrong-answer" as const] : []),
  ])];
}

export function reconcileAnswerFeedback(feedback: { issues: string[] } | undefined, correct: string) {
  return feedback ? { ...feedback,
    issues: [...new Set([...feedback.issues.filter(issue => issue !== "wrong-answer"), ...(!correct ? ["wrong-answer"] : [])])] } : undefined;
}
