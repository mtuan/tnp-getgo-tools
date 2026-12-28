import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, RejectedAiProposal, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js";
import { contentValuesEqual, valueDifferences, type QuestionContentDifference } from "../../quiz-editor/domain/question-comparison.js";
import { questionTextContent, textOf } from "./keep-question-text.js";
import { aboutDigits, checkLatexText } from "./latex-question-text.js";

/** A check stopped a complete result. The job fails, and a person can still apply `rejected`. */
export class RejectedProposalError extends Error {
  constructor(message: string, readonly rejected: RejectedAiProposal) { super(message); }
}

const object = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** The parts of a question that a static AI result can change. */
function content(question: ContestQuizQuestionRecord) {
  const explanation = object(question.explanation);
  return {
    text_en: textOf(question.text_en), text_vn: textOf(question.text_vn), images: question.image_datas ?? [],
    answer: question.answer, "explanation.en": textOf(explanation.en), "explanation.vi": textOf(explanation.vi),
  };
}

// Saving tidies the text, so a saved field is compared in its tidied form too.
const sameField = (left: unknown, right: unknown) => contentValuesEqual(left, right)
  || (typeof left === "string" && typeof right === "string" && normalizeQuestionText(left.trim()) === normalizeQuestionText(right.trim()));

/** True when the words, numbers or symbols of the question or a choice differ, not only their format. */
export function changesQuestionWording(before: ContestQuizQuestionRecord, after: ContestQuizQuestionRecord): boolean {
  const digitNumbers = aboutDigits([textOf(before.text_en), textOf(before.text_vn)]);
  const differs = (left: unknown, right: unknown) => {
    const [original, updated] = [textOf(left), textOf(right)];
    if (!original.trim() || questionTextContent(original, true) === questionTextContent(updated, true)) return false;
    // Bars over letters are format too; the content of a replaced image is not.
    const check = checkLatexText(original, updated, { digitNumbers });
    return Boolean(check.problem) || check.replaced.length > 0;
  };
  const [old, next] = [before, after].map(question => object(object(question.answer).choices));
  return differs(before.text_en, after.text_en) || differs(before.text_vn, after.text_vn)
    || Object.keys(old).some(key => differs(String(old[key] ?? ""), String(next[key] ?? "")));
}

/** The reasons in one line: without the excerpts, and with the fields that have the same cause together. */
export function shortReasons(reasons: string[]): string {
  const fields = new Map<string, string[]>();
  for (const reason of reasons) {
    const [, start, field, cause] = /^(Not changed: |Không đổi: )(.+?)(, (?:because|vì) .+)$/su.exec(reason.replace(/ \(“.*”[^)]*\)/su, "")) ?? [];
    const key = start ? `${start}\n${cause}` : reason;
    fields.set(key, [...fields.get(key) ?? [], ...(field ? [field] : [])]);
  }
  return [...fields].map(([key, names]) => names.length ? key.replace("\n", names.join(", ")) : key).join(" ");
}

/** What applying a rejected proposal would do to a question. */
export interface RejectedChanges {
  before: ContestQuizQuestionRecord;
  /** The question with the whole proposal, marked for review. */
  proposed: ContestQuizQuestionRecord;
  /** Before (dynamicValue) and after (staticValue), per field. Empty when the question already has it all. */
  differences: QuestionContentDifference[];
  changesWording: boolean;
}

export function rejectedChanges(before: ContestQuizQuestionRecord, after: ContestQuizQuestionRecord): RejectedChanges {
  return {
    before,
    proposed: { ...after, reviewStages: { static: false, dynamic: Boolean(after.reviewStages?.dynamic) } },
    differences: valueDifferences("", content(before), content(after)),
    changesWording: changesQuestionWording(before, after),
  };
}

/**
 * Applies the rejected proposal of a static job to the question as it is now. "stale" when a field it changes was edited
 * after the job started, so that applying never overwrites someone's later edit.
 */
export function previewRejectedProposal(job: Pick<DynamicQuestionAiJob, "input" | "result" | "rejected">, current: ContestQuizQuestionRecord): RejectedChanges | "stale" | undefined {
  if (!job.rejected) return undefined;
  const input = job.input.question as ContestQuizQuestionRecord;
  const apply = (question: ContestQuizQuestionRecord, result: StaticQuestionAnswerResult) => applyAiAnswer(structuredClone(question), result);
  try {
    const known = [content(input), content(apply(input, job.rejected.result))];
    // The part of the result that passed the checks may be in the question already.
    if (job.result) known.push(content(apply(input, job.result as StaticQuestionAnswerResult)));
    const now = content(current);
    const stale = (Object.keys(now) as Array<keyof typeof now>).some(field =>
      !sameField(known[0][field], known[1][field]) && !known.some(version => sameField(version[field], now[field])));
    if (stale) return "stale";
    const changes = rejectedChanges(current, apply(current, job.rejected.result));
    return changes.differences.length ? changes : undefined;
  } catch {
    return undefined;
  }
}
