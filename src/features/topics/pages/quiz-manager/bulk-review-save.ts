import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import { questionReviewStageIsVerified } from "../../../quiz-editor/domain/question-status";
import type { QuestionSaveFailure } from "../../domain/question-batch-save";

export type BulkReviewPlan = {
  /** Every record to save. Each is saved on its own, so one that fails does not hold back the others. */
  reviewed: ContestQuizQuestionRecord[];
  skipped: Array<{ record: ContestQuizQuestionRecord; reason: string }>;
  staticCount: number;
  dynamicCount: number;
};

/** A question Review all left for a person. Plain data so the last report survives closing the dialog and reloads. */
export type SkippedRow = { key: string; label: string; reason: string; quizKey?: string; questionNo?: string };

/** The rows of a saved report that a new check of the same questions still skips, with their current reasons. */
export function recheckedRows(rows: SkippedRow[], skipped: BulkReviewPlan["skipped"]): SkippedRow[] {
  const reasons = new Map(skipped.map(({ record, reason }) => [String(record.question_no), reason]));
  return rows.flatMap(row => {
    if (row.questionNo === undefined) return [row];
    const reason = reasons.get(row.questionNo);
    return reason === undefined ? [] : [{ ...row, reason }];
  });
}

/** Saves the planned reviews. A question that cannot be saved moves to `skipped` with its reason and is not counted. */
export async function saveBulkReview(
  plan: BulkReviewPlan,
  saveMany: (records: ContestQuizQuestionRecord[],
    onFailure?: QuestionSaveFailure<ContestQuizQuestionRecord>) => Promise<ContestQuizQuestionRecord[]>,
  questions: ContestQuizQuestionRecord[],
): Promise<BulkReviewPlan> {
  if (!plan.reviewed.length) return plan;
  const failures = new Map<string, string>();
  await saveMany(plan.reviewed, (record, message) => { failures.set(String(record.question_no), message); });
  if (!failures.size) return plan;
  const original = new Map(questions.map(record => [String(record.question_no), record]));
  const failed = plan.reviewed.filter(record => failures.has(String(record.question_no)));
  // Only questions this run would have newly reviewed were counted.
  const newlyReviewed = (stage: "static" | "dynamic") => failed.filter(record => questionReviewStageIsVerified(record, stage)
    && !questionReviewStageIsVerified(original.get(String(record.question_no)) ?? record, stage)).length;
  const alreadySkipped = new Set(plan.skipped.map(({ record }) => String(record.question_no)));
  return {
    reviewed: plan.reviewed.filter(record => !failures.has(String(record.question_no))),
    skipped: [...plan.skipped, ...failed.filter(record => !alreadySkipped.has(String(record.question_no)))
      .map(record => ({ record, reason: failures.get(String(record.question_no))! }))]
      .sort((a, b) => Number(a.record.question_no) - Number(b.record.question_no)),
    staticCount: plan.staticCount - newlyReviewed("static"),
    dynamicCount: plan.dynamicCount - newlyReviewed("dynamic"),
  };
}
