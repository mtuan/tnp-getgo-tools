import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js";
import { labelledLatexRenderErrors } from "./latex-render-check.js";

export interface SymbolEdit { id: string; text: string }

const outsideMath = (text: string) => text
  .replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, " ");
/** Ordinary words of three letters or more. Single letters, capitals such as ABCD and units such as cm² are symbols. */
const wordsOf = (text: string) => outsideMath(text).normalize("NFC")
  .match(/(?<![\p{L}\ufffd])\p{L}\p{Ll}{2,}(?![\p{L}\ufffd])/gu)?.map(word => word.toLowerCase()) ?? [];
const countOf = (words: string[]) => words.reduce((counts, word) => counts.set(word, (counts.get(word) ?? 0) + 1), new Map<string, number>());
const missingFrom = (words: string[], others: string[]) => {
  const left = countOf(others);
  return words.filter(word => {
    const count = left.get(word) ?? 0;
    left.set(word, count - 1);
    return count <= 0;
  });
};

/** A translation written around a wrong symbol ("the number replacing the sign !") may need a few other words. */
const translatedWordChanges = 5;

/** True when the paper prints this text, rather than Tools having translated it. */
function isPrinted(text: string, printed: string) {
  const words = wordsOf(text);
  return !words.length || missingFrom(words, wordsOf(printed)).length <= words.length * 0.2;
}

/** The edits that change something. */
export function changedSymbolEdits(record: ContestQuizQuestionRecord, edits: SymbolEdit[]) {
  const fields = staticLatexFields(structuredClone(record));
  return edits.filter(edit => fields.get(edit.id)?.text !== edit.text);
}

/**
 * Why a correction cannot be saved. Only symbols may change: the ordinary words of printed text and every picture stay
 * as they are, so the paper's wording is never rewritten.
 */
export function symbolFixProblems(record: ContestQuizQuestionRecord, printed: string, edits: SymbolEdit[]): string[] {
  const fields = staticLatexFields(structuredClone(record));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { id, text } of edits) {
    const before = fields.get(id)?.text;
    if (before === undefined || seen.has(id)) { problems.push(`${id} is not a field of this question, or is listed twice.`); continue; }
    seen.add(id);
    if (!text.trim() || text.includes("\ufffd")) { problems.push(`${id} is empty or still has unreadable characters.`); continue; }
    if (JSON.stringify(inlineImageAssetReferences(before)) !== JSON.stringify(inlineImageAssetReferences(text)) || (before.trim().startsWith("asset:") && before !== text))
      problems.push(`${id} changes a picture.`);
    if (id.startsWith("explanation.")) continue;
    const removed = missingFrom(wordsOf(before), wordsOf(text));
    const added = missingFrom(wordsOf(text), wordsOf(before));
    // A word with unreadable characters is not counted before, and is a new word after.
    const broken = before.split(/\s+/).filter(word => word.includes("\ufffd")).length;
    const allowed = isPrinted(before, printed) ? 0 : translatedWordChanges;
    if (removed.length > allowed || added.length > allowed + broken)
      problems.push(`${id} changes words, not only symbols (${[...removed, ...added].slice(0, 6).join(", ")}).`);
  }
  const known = new Set(labelledLatexRenderErrors([...fields].map(([id, field]) => [id, field.text])));
  return [...problems, ...labelledLatexRenderErrors(edits.map(edit => [edit.id, edit.text])).filter(error => !known.has(error))];
}
