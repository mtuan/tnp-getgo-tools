import { formatImageAssetReference } from "../../../shared/domain/image-asset-reference.js";

export type ScanRegion = { page: number; bbox: number[]; choice: string };

/** Digital transcriptions must be backed by the question's own mapped PDF text. */
type PositionedText = { text?: string; page?: number; bbox?: number[] };

function matchesStackedFraction(choice: string, index: number, elements: PositionedText[]) {
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(choice.trim());
  if (!fraction) return false;
  const label = String.fromCharCode(65 + index);
  const denominators = elements.filter(element => element.bbox?.length === 4
    && element.text?.trim().match(new RegExp(`^${label}[.)]\\s*(\\d+)$`))?.[1] === fraction[2]);
  if (denominators.length !== 1) return false;
  const denominator = denominators[0]!;
  const [left, top, right, bottom] = denominator.bbox!;
  const numerators = elements.filter(element => {
    if (element.page !== denominator.page || element.bbox?.length !== 4 || !/^\d+$/.test(element.text?.trim() ?? "")) return false;
    const [x, y] = element.bbox;
    return Math.abs(x - right) <= Math.max(8, (right - left) / 2) && y < top && top - y <= bottom - top;
  });
  return numerators.length === 1 && numerators[0]?.text?.trim() === fraction[1];
}

export function pdfTranscriptionMatches(body: string, choices: string[], source: string, number?: number, elements: PositionedText[] = []) {
  const normalize = (text: string) => text.normalize("NFKC").replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"').replace(/\s+/g, "");
  const raw = normalize(source);
  const chunks = body.split(/image:p\d+-[a-z0-9_-]+|!\[[^\]]*\]\([^)]*\)/gi).map(normalize).filter(Boolean);
  if (!raw || !chunks.length) return false;
  const firstNumber = /(?:^|\n)\s*(?:[A-Z])?(\d{1,3})[.)]\s/i.exec(source)?.[1];
  if (number !== undefined && firstNumber !== undefined && Number(firstNumber) !== number) return false;
  let offset = 0;
  const textChoices = choices.filter((choice, index) => !/^(?:image:|asset:)/i.test(choice) && !matchesStackedFraction(choice, index, elements));
  for (const part of [...chunks, ...textChoices.map(normalize).filter(Boolean)]) {
    const at = raw.indexOf(part, offset);
    if (at < 0) return false;
    offset = at + part.length;
  }
  return true;
}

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
