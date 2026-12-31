import { pdfArtworkDisplaySize } from "../../topics/domain/pdf-display-geometry.js";
import { withoutMarkLabels } from "../../topics/domain/printed-marks.js";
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
    // Hyphens are dropped on both sides: PDF lines break words as "back-" + "wards".
    .replace(/[“”]/g, '"').replace(/[-\u00ad\u2010\u2011]/g, "").replace(/\s+/g, "");
  // Printed marks are saved as metadata, not in the question text, so neither side is compared with them.
  const raw = normalize(withoutMarkLabels(source));
  const figures = /image:p\d+-[a-z0-9_-]+|!\[[^\]]*\]\([^)]*\)/gi;
  const chunks = withoutMarkLabels(body).split(figures).map(normalize).filter(Boolean);
  if (!raw || !chunks.length) return false;
  const firstNumber = /(?:^|\n)\s*(?:[A-Z])?(\d{1,3})[.)]\s/i.exec(source)?.[1];
  if (number !== undefined && firstNumber !== undefined && Number(firstNumber) !== number) return false;
  let offset = 0;
  const textChoices = choices.filter((choice, index) => !/^(?:image:|asset:)/i.test(choice) && !matchesStackedFraction(choice, index, elements));
  // A figure inside a choice ("+ for image:p1-image-4") is checked as the text around it.
  const parts = [...chunks, ...textChoices.flatMap(choice => choice.split(figures)).map(normalize).filter(Boolean)];
  let exact = true;
  for (const part of parts) {
    const at = raw.indexOf(part, offset);
    if (at < 0) { exact = false; break; }
    offset = at + part.length;
  }
  return exact || overlappingSpansMatch(parts.join(""), raw);
}

/**
 * Some PDFs draw text as overlapping spans, so a letter at each seam is repeated ("It ta" + "akes").
 * The transcription then matches as an in-order subsequence of the source with a few extra characters.
 */
function overlappingSpansMatch(transcript: string, raw: string) {
  let at = 0;
  for (const char of transcript) {
    at = raw.indexOf(char, at);
    if (at < 0) return false;
    at += 1;
  }
  // Question numbers and choice labels are printed but not transcribed.
  const printed = raw.replace(/^\d{1,3}[.)]/, "").replace(/\(?[A-E]\)/g, "").replace(/[()]/g, "");
  return transcript.length >= 0.75 * printed.length;
}

export function sourceDisplayReference(filename: string, element: { bbox?: number[] }, scannedPageWidth?: number) {
  const size = pdfArtworkDisplaySize(element.bbox, scannedPageWidth);
  return formatImageAssetReference({ path: filename, ...(size ? { ...size, customSize: true } : {}) });
}

export const pdfSourceReviewPrefix = "Source transcription needs review:";
/** Starts the note on a question whose PDF artwork could not be saved or verified. */
export const pdfArtworkMissingNote = "PDF artwork needs review:";

export function needsPdfSourceReview(question: { feedback?: { note?: string } }) {
  return question.feedback?.note?.includes(pdfSourceReviewPrefix) ?? false;
}

type TranscriptionElement = PositionedText & { id: string; type: string; role?: string; derivedFrom?: string[] };

/** Heavy vector figures already have an extracted image. Keep their anchors and the original manifest. */
export function pdfTranscriptionPages(pages: Array<{ number: number; text?: string; elements: TranscriptionElement[] }>) {
  const toPrompt = (page: (typeof pages)[number], omit = new Set<string>()) => ({
    number: page.number, text: page.text,
    elements: page.elements.filter(element => !omit.has(element.id))
      .map(({ id, type, text, role, bbox }) => ({ id, type, text, role, bbox })),
  });
  const full = pages.map(page => toPrompt(page));
  // Leave room for the instructions, coverage checklist, and provider request framing.
  if (JSON.stringify(full).length < 700_000) return full;
  return pages.map(page => {
    const covered = new Set(page.elements.flatMap(element =>
      element.type === "image" && (element.derivedFrom?.length ?? 0) >= 50 ? element.derivedFrom! : []));
    const drawings = new Set(page.elements.filter(element => element.type === "drawing" && covered.has(element.id)).map(element => element.id));
    return toPrompt(page, drawings);
  });
}

/**
 * What the import may have left out: numbers skipped between question 1 and the last one, and pages that hold
 * artwork but no readable text, scan or question. Empty when nothing looks missing.
 */
export function pdfImportGapWarning(questionIds: string[],
  pages: Array<{ number: number; elements: Array<{ id: string; type: string; role?: string; text?: string }> }>, mappedElementIds: ReadonlySet<string>) {
  const numbers = new Set(questionIds.flatMap(id => /^q(\d+)(?:-duplicate-\d+)?$/.exec(id)?.[1] ?? []).map(Number));
  const missing = Array.from({ length: Math.max(0, ...numbers) }, (_, index) => index + 1).filter(number => !numbers.has(number));
  const unread = pages.filter(page => page.elements.length
    && !page.elements.some(element => element.text?.trim() || element.role === "scanned-page" || mappedElementIds.has(element.id)));
  return [
    ...(missing.length ? [`Missing questions: ${missing.map(number => `Q${number}`).join(", ")}.`] : []),
    ...(unread.length ? [`No text could be read on PDF page(s) ${unread.map(page => page.number).join(", ")}.`] : []),
  ].join(" ");
}

type ImportedQuestion = { id: string; kind?: string; text?: Record<string, string>; assets?: unknown[];
  answer?: { choices?: Record<string, unknown>; correct?: unknown }; feedback?: { note?: string } };

/** An import saves everything it can. This names, for the job's result, the questions where something is missing or failed. */
export function pdfImportProblems(questions: ImportedQuestion[]) {
  const names = (found: (question: ImportedQuestion) => boolean) =>
    questions.filter(question => question.kind !== "context" && found(question)).map(({ id }) => id.replace(/^q/, "Q")).join(", ");
  const note = (question: ImportedQuestion) => question.feedback?.note ?? "";
  const pictures = names(question => Object.values(question.answer?.choices ?? {}).some(choice => !String(choice).trim())
    || note(question).includes(pdfArtworkMissingNote)
    || (/mapping for body|Scan figure \d+ requires|body figure missing|Question text needs image/.test(note(question))
      && !question.assets?.length && !Object.values(question.text ?? {}).some(value => value.includes("](asset:"))));
  const text = names(question => !question.text?.en?.trim());
  const failed = names(question => note(question).includes("AI request failed"));
  const answers = names(question => !String(question.answer?.correct ?? "").trim());
  return [
    text && `No question text: ${text}.`, pictures && `Pictures or choices missing: ${pictures}.`,
    failed && `Solving or translating failed: ${failed}.`, answers && `No answer: ${answers}.`,
  ].filter(Boolean).join(" ");
}

export function addImportWarning<T extends object>(warnings: WeakMap<T, string[]>, row: T, message: string) {
  warnings.set(row, [...(warnings.get(row) ?? []), message]);
}

/** A question number can repeat in one PDF (one paper per exam), so its place in the import is part of the key. */
export const scanRegionKey = (position: number, number: number, index: number) => `row${position}-q${number}-scan-${index}`;

export function collectValidScanRegions<T extends { number: number; choices: string[]; elementIds: string[]; scanFigures: ScanRegion[] }>(
  questions: T[], scannedPages: Array<{ id: string; page?: number }>, hasVerifiedCrop: (number: number, choice: string) => boolean,
  warnings: WeakMap<T, string[]>,
) {
  const owners = new Map<string, string>();
  const regions: Array<ScanRegion & { key: string }> = [];
  for (const [position, row] of questions.entries()) for (const [index, region] of (row.scanFigures ?? []).entries()) {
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
    regions.push({ ...region, key: scanRegionKey(position, row.number, index) });
  }
  return regions;
}

export function importFeedbackIssues(warnings: string[], correct: string) {
  const questionWarnings = warnings.filter(message => !/source answer unavailable|answer.*uncertain/i.test(message));
  return [...new Set([
    // Element IDs such as p2-image-5 name a source element, not a missing image.
    ...(warnings.some(message => /image|figure|crop|artwork/i.test(message.replace(/\b(?:p\d+|page-\d+)-[\w.-]+/gi, "")))
      ? ["missing-image" as const] : []),
    ...(questionWarnings.length ? ["wrong-question" as const] : []),
    ...(!correct ? ["wrong-answer" as const] : []),
  ])];
}

export function reconcileAnswerFeedback(feedback: { issues: string[] } | undefined, correct: string) {
  return feedback ? { ...feedback,
    issues: [...new Set([...feedback.issues.filter(issue => issue !== "wrong-answer"), ...(!correct ? ["wrong-answer"] : [])])] } : undefined;
}
