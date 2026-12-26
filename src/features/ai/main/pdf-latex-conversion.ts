import { labelledLatexRenderErrors } from "../domain/latex-render-check.js";
import { checkLatexProposal, type LatexProposal } from "../domain/latex-proposal.js";
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js";
import { staticReviewSnapshot, type StaticReviewHistoryEntry } from "../../topics/domain/static-review-history.js";
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

type ImportedQuestion = {
  category?: string; text: { en?: string; vi?: string }; assets: string[];
  answer?: Record<string, unknown>; staticReviewHistory?: StaticReviewHistoryEntry[];
};

/** The entry that keeps the question as the PDF printed it, before the import wrote it in LaTeX. */
const entryId = "pdf-import-latex";

/** The question as transcribed from the PDF: the version to compare with the source text and artwork. */
export function pdfTranscribedVersion<T extends { staticReviewHistory?: Array<{ id: string; before: unknown }> }>(question: T): T {
  const before = question.staticReviewHistory?.find(entry => entry.id === entryId)?.before;
  return before && typeof before === "object" ? { ...question, ...before } : question;
}

/**
 * Applies the LaTeX the solve request returned for a question or its shared context, after the same check as /latex.
 * The transcribed version goes into the review history, so the change (and a replaced picture) can be undone there.
 */
export function applyPdfLatex<T extends ImportedQuestion>(question: T, proposal: LatexProposal, now = new Date().toISOString()): { question: T; notes: string[] } {
  const broken = labelledLatexRenderErrors(proposal.edits.map(({ id, text }) => [id, text]));
  if (broken.length) return { question, notes: [`LaTeX was not applied, because it cannot be displayed: ${broken.join("; ")}`] };
  const record = { question_no: 0, text_en: question.text.en, text_vn: question.text.vi, image_datas: question.assets,
    ...(question.answer ? { answer: question.answer } : {}) } as unknown as ContestQuizQuestionRecord;
  let checked: ReturnType<typeof checkLatexProposal>;
  try { checked = checkLatexProposal(record, proposal); }
  catch (error) { return { question, notes: [error instanceof Error ? error.message : String(error)] }; }
  const notes = checked.latexNotes ?? [];
  if (!checked.latexRevision.length) return { question, notes };
  const applied = applyAiAnswer(record, { ...checked, correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "" });
  const next = { ...question, text: { ...question.text, en: applied.text_en, ...(applied.text_vn === undefined ? {} : { vi: applied.text_vn }) },
    assets: applied.image_datas, ...(question.answer ? { answer: applied.answer } : {}) } as T;
  const snapshot = (value: T) => staticReviewSnapshot({ ...value, answer: value.answer ?? {}, explanation: undefined } as unknown as CompetitionQuestionV2);
  const history = question.staticReviewHistory ?? [];
  const first = history.find(entry => entry.id === entryId);
  return { notes, question: { ...next, staticReviewHistory: [...history.filter(entry => entry.id !== entryId),
    { id: entryId, changedAt: now, before: first?.before ?? snapshot(question), after: snapshot(next) }] } };
}
