import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { ExplanationPreview } from "../../../shared/ui/QuestionPreview";
import { questionService } from "../../quiz-editor/components/question-service";
import { applyStaticQuestionChanges } from "../../quiz-editor/domain/apply-static-question-changes";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison";
import { textOf } from "../domain/keep-question-text";
import { rejectedChanges, shortReasons, type RejectedChanges } from "../domain/rejected-proposal";

type Side = ContestQuizQuestionRecord;

/** One changed part of the question, shown the way the question itself is shown. */
function ChangedParts({ locale, changes, manifestPath }: { locale: "en" | "vi"; changes: RejectedChanges; manifestPath: string }) {
  const labels = (locale === "vi" ? vi : en).quizCompare;
  const changed = (path: string) => changes.differences.some(item => item.path === path || item.path.startsWith(`${path}.`) || item.path.startsWith(`${path}[`));
  const empty = <p>{labels.comparisonEmptyValue}</p>;
  const preview = (record: Side, only: Partial<Side>, language: "en" | "vi", hideAnswer: boolean) => <ui.QuestionReviewPreview
    question={questionService.loadStatic({ ...record, text_en: "", text_vn: "", image_datas: [], ...only }).question}
    manifestPath={manifestPath} supportedLanguages={[language]} locale={locale} hideAnswer={hideAnswer} hideExplanation />;
  const text = (key: "text_en" | "text_vn") => (record: Side) => textOf(record[key]).trim()
    ? preview(record, { [key]: record[key] }, key === "text_en" ? "en" : "vi", true) : empty;
  const explanation = (key: "en" | "vi") => (record: Side) => {
    const value = textOf((record.explanation as Record<string, unknown> | undefined)?.[key]);
    return value.trim() ? <ExplanationPreview value={value} manifestPath={manifestPath} /> : empty;
  };
  const parts: Array<[path: string, label: string, render: (record: Side) => ReactNode]> = [
    ["text_en", labels.comparisonEnglishText, text("text_en")],
    ["text_vn", labels.comparisonVietnameseText, text("text_vn")],
    ["images", labels.comparisonImages, record => Array.isArray(record.image_datas) && record.image_datas.length
      ? preview(record, { image_datas: record.image_datas }, locale, true) : empty],
    ["answer", labels.answerColumn, record => preview(record, {}, locale, false)],
    ["explanation.en", labels.comparisonExplanationEnglish, explanation("en")],
    ["explanation.vi", labels.comparisonExplanationVietnamese, explanation("vi")],
  ];
  return <div className="question-match-differences">
    {parts.filter(([path]) => changed(path)).map(([path, label, render]) => <article key={path} className="question-match-difference">
      <h3>{label}</h3>
      <div className="question-match-values question-surface is-rendered">
        <section><h4>{labels.staticReviewHistoryBefore}</h4>{render(changes.before)}</section>
        <section><h4>{labels.staticReviewHistoryAfter}</h4>{render(changes.proposed)}</section>
      </div>
    </article>)}
  </div>;
}

/**
 * "Apply anyway" for a result that a check refused. It first shows the reason and each changed part before and after,
 * and nothing changes until the person confirms there. The result then opens as a draft to save.
 */
export function RejectedProposal({ locale, reasons, changes, manifestPath, disabled = false, onApply }: {
  locale: "en" | "vi";
  reasons: string[];
  changes: RejectedChanges | "stale";
  manifestPath: string;
  disabled?: boolean;
  onApply(proposed: ContestQuizQuestionRecord): void;
}) {
  const copy = (locale === "vi" ? vi : en).rejectedProposal;
  const [open, setOpen] = useState(false);
  if (changes === "stale") return <p>{copy.stale}</p>;
  return <>
    <ui.Button variant="outline" color="warning" icon={<AlertTriangle size={16} />} disabled={disabled}
      onClick={() => setOpen(true)}>{copy.apply}</ui.Button>
    {open && <ui.DialogFrame presentation="modal" className="question-match-dialog" title={copy.apply} busy={false} error={null}
      onClose={() => setOpen(false)} onSubmit={(event: FormEvent) => event.preventDefault()}
      footer={<ui.Button variant="solid" color="primary" icon={<AlertTriangle size={16} />} disabled={disabled}
        onClick={() => { onApply(changes.proposed); setOpen(false); }}>{changes.changesWording ? copy.applyWording : copy.apply}</ui.Button>}>
      <p className="question-match-description">{copy.description}</p>
      {changes.changesWording && <ui.Banner tone="error"><strong>{copy.wording}</strong></ui.Banner>}
      <ui.Banner tone="warning">{shortReasons(reasons)}</ui.Banner>
      <ChangedParts locale={locale} changes={changes} manifestPath={manifestPath} />
    </ui.DialogFrame>}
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
export function DynamicTurnOutcome({ locale, jobId, record, manifestPath, disabled, onApply, onRetry }: {
  locale: "en" | "vi";
  jobId: string;
  record: ContestQuizQuestionRecord;
  manifestPath: string;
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
  return <RejectedProposal locale={locale} reasons={reasons} changes={edited ? "stale" : preview} manifestPath={manifestPath} disabled={disabled}
    onApply={proposed => onApply(job, proposed)} />;
}
