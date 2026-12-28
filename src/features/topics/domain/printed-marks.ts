/** A printed score label in brackets, such as "(5 marks)", "[1.5 points]" or "(5 điểm)". */
const label = String.raw`[(\[（]\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:marks?|points?|pts?|điểm)\s*[)\]）]`;
const anyLabel = new RegExp(label, "giu");
/** "a) … (1 point)": the marks may belong to that part only, so they stay in the text. */
const partMarker = /(?:^|[\s(])[a-h]\)\s/;
const sentenceEnd = /[.?!:…][\s"'”’)$*]*$/;

type LocalizedText = { en: string; vi?: string };

/** Drops every printed score label, to compare a transcription with its PDF text. */
export const withoutMarkLabels = (text: string) => text.replace(anyLabel, " ");

function takeMarks(text: string): { text: string; marks: number } | undefined {
  const found = [...text.matchAll(anyLabel)];
  if (found.length !== 1) return undefined;
  const before = text.slice(0, found[0]!.index);
  const after = text.slice(found[0]!.index + found[0]![0].length);
  if (partMarker.test(before)) return undefined;
  // Inside a sentence ("a goal (3 points) and a miss") the number is part of the problem.
  if (before.trim() && after.trim() && !sentenceEnd.test(before)) return undefined;
  const marks = Number(found[0]![1]!.replace(",", "."));
  // A label on its own last line takes that line with it.
  const rest = !before.trim() ? before + after.trimStart() : !after.trim() ? before.trimEnd()
    : before.replace(/[ \t]+$/, "") + after.replace(/^[ \t]+(?=\r?\n)/, "");
  return marks > 0 && rest.trim() ? { text: rest, marks } : undefined;
}

/**
 * Splits the marks printed for a whole question from its text, in every language. Nothing else in the text changes.
 * Returns undefined, leaving the text alone, when the label is missing, unclear or differs between the languages.
 */
export function splitPrintedMarks(text: LocalizedText): { text: LocalizedText; marks: number } | undefined {
  const en = takeMarks(text.en);
  if (!en) return undefined;
  if (!text.vi || withoutMarkLabels(text.vi) === text.vi) return { text: { ...text, en: en.text }, marks: en.marks };
  const vi = takeMarks(text.vi);
  return vi?.marks === en.marks ? { text: { ...text, en: en.text, vi: vi.text }, marks: en.marks } : undefined;
}

/**
 * The text of a question whose marks are already saved, without the same marks printed in it again. An editor opened
 * before the marks moved, or an undone change, would otherwise bring the label back.
 */
export function withoutSavedMarks<T>(text: T, marks: number | undefined): T | LocalizedText {
  const { en, vi } = text as { en?: unknown; vi?: unknown };
  if (!marks || typeof en !== "string" || (vi !== undefined && typeof vi !== "string")) return text;
  const split = splitPrintedMarks({ en, ...(vi === undefined ? {} : { vi }) });
  return split?.marks === marks ? split.text : text;
}

/** The same for dynamic question code: drops the label where it ends a line, a string or a sentence. */
export function codeWithoutSavedMarks(source: string, marks: number | undefined): string {
  if (!marks) return source;
  return source.replace(new RegExp(String.raw`[ \t]*${label}`, "giu"), (found, value: string, at: number) =>
    Number(value.replace(",", ".")) === marks
      && (/^[ \t]*(?:\r?\n|\\n|['"`]|$)/.test(source.slice(at + found.length)) || sentenceEnd.test(source.slice(0, at))) ? "" : found);
}
