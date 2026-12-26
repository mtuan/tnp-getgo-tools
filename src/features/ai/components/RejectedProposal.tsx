import { useEffect, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { QuestionDifferencesDialog } from "../../quiz-editor/components/QuestionMatchDetailsDialog";
import { applyStaticQuestionChanges } from "../../quiz-editor/domain/apply-static-question-changes";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison";
import { rejectedChanges, type RejectedChanges } from "../domain/rejected-proposal";

/**
 * "Apply anyway" for a result that a check refused. It first shows the reasons and every change, and nothing changes
 * until the person confirms there. The result then opens as a draft to save.
 */
export function RejectedProposal({ locale, reasons, changes, disabled = false, onApply }: {
  locale: "en" | "vi";
  reasons: string[];
  changes: RejectedChanges | "stale";
  disabled?: boolean;
  onApply(proposed: ContestQuizQuestionRecord): void | Promise<void>;
}) {
  const catalog = locale === "vi" ? vi : en;
  const copy = catalog.rejectedProposal;
  const labels = catalog.quizCompare;
  const [open, setOpen] = useState(false);
  if (changes === "stale") return <p>{copy.stale}</p>;
  return <>
    <ui.Button variant="outline" color="warning" icon={<AlertTriangle size={16} />} disabled={disabled}
      onClick={() => setOpen(true)}>{copy.apply}</ui.Button>
    {open && <QuestionDifferencesDialog
      differences={changes.differences}
      copy={{
        ...labels,
        comparisonDetailsTitle: copy.apply,
        comparisonDetailsDescription: copy.description,
        comparisonDynamicValue: labels.staticReviewHistoryBefore,
        comparisonStaticValue: labels.staticReviewHistoryAfter,
        comparisonDynamicOnly: labels.staticReviewHistoryBeforeOnly,
        comparisonStaticOnly: labels.staticReviewHistoryAfterOnly,
      }}
      controls={<>
        {changes.changesWording && <ui.Banner tone="error"><strong>{copy.wording}</strong></ui.Banner>}
        <ui.Banner tone="warning">{reasons.map((reason, index) => <div key={index}>{reason}</div>)}</ui.Banner>
      </>}
      newSide="static"
      actionIcon={<AlertTriangle size={16} />}
      onClose={() => setOpen(false)}
      onFixAll={async () => { await onApply(changes.proposed); setOpen(false); }}
      fixAllLabel={changes.changesWording ? copy.applyWording : copy.apply}
    />}
  </>;
}

/** For a failed job that left nothing to apply: says so and runs the same request again. */
export function NothingToApply({ locale, disabled = false, onRetry }: { locale: "en" | "vi"; disabled?: boolean; onRetry(): void }) {
  const catalog = locale === "vi" ? vi : en;
  return <>
    <p>{catalog.rejectedProposal.nothing}</p>
    <ui.Button icon={<RotateCcw size={16} />} disabled={disabled} onClick={onRetry}>{catalog.jobs.retry}</ui.Button>
  </>;
}

/** The same for the last turn of a Dynamic conversation: static edits that a check left out, or a job that failed. */
export function DynamicTurnOutcome({ locale, jobId, record, disabled, onApply, onRetry }: {
  locale: "en" | "vi";
  jobId: string;
  record: ContestQuizQuestionRecord;
  disabled: boolean;
  onApply(job: DynamicQuestionAiJob, proposed: ContestQuizQuestionRecord): void;
  onRetry(): void;
}) {
  const [job, setJob] = useState<DynamicQuestionAiJob | null>(null);
  useEffect(() => {
    let active = true;
    void window.getgo.getDynamicQuestionAiJob(jobId).then(loaded => { if (active) setJob(loaded); }, () => undefined);
    return () => { active = false; };
  }, [jobId]);
  if (job?.status === "failed") return <NothingToApply locale={locale} disabled={disabled} onRetry={onRetry} />;
  if (!job?.rejectedStaticChanges) return null;
  const { reasons, changes } = job.rejectedStaticChanges;
  const input = job.input.question as ContestQuizQuestionRecord;
  // Only on the text the AI saw: a later edit is never overwritten.
  const edited = (["text_en", "text_vn", "image_datas"] as const).some(field => !contentValuesEqual(input[field], record[field]));
  let preview: RejectedChanges | undefined;
  try { preview = rejectedChanges(record, applyStaticQuestionChanges(record, changes)); } catch { return null; }
  if (!preview.differences.length) return null;
  return <RejectedProposal locale={locale} reasons={reasons} changes={edited ? "stale" : preview} disabled={disabled}
    onApply={proposed => onApply(job, proposed)} />;
}
