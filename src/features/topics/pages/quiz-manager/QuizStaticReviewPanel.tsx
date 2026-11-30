import { useEffect, useState } from "react";
import { Pencil, RefreshCw, Save, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";
import { reflectDynamicIntoExistingStaticFields } from "../../../quiz-editor/domain/reflect-dynamic-static-fields";

type StaticReviewCopy = InlineQuestionEditorCopy & {
  staticQuestion: string;
  editQuestion: string;
  questionLabel: string;
  markStaticReviewed: string;
  markStaticPending: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
  advancedEdit: string;
  reflectDynamicQuestion: string;
  aiAnswer: string;
};

function applyAiAnswer(record: ContestQuizQuestionRecord, result: StaticQuestionAnswerResult): ContestQuizQuestionRecord {
  const answer = record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as Record<string, unknown>
    : null;
  if (!answer) throw new Error("This question does not have an editable answer field.");
  const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
    ? answer.choices as Record<string, unknown>
    : null;
  let correct: unknown;
  if (choices) {
    if (!result.correctChoice || !Object.hasOwn(choices, result.correctChoice))
      throw new Error(`AI returned choice “${result.correctChoice || result.correctValue}”, which is not one of the existing choices.`);
    correct = result.correctChoice;
  } else {
    const current = answer.correct;
    correct = typeof current === "number" && result.correctValue.trim() !== ""
      ? Number(result.correctValue)
      : result.correctValue;
    if (typeof current === "number" && !Number.isFinite(correct))
      throw new Error(`AI returned “${result.correctValue}”, which is not a valid number.`);
  }
  const currentExplanation = record.explanation && typeof record.explanation === "object" && !Array.isArray(record.explanation)
    ? record.explanation as Record<string, unknown>
    : {};
  return {
    ...record,
    answer: { ...answer, correct },
    explanation: { ...currentExplanation, en: result.explanation.en, vi: result.explanation.vi },
  };
}

async function waitForAiAnswer(jobId: string): Promise<DynamicQuestionAiJob> {
  for (;;) {
    const job = await window.getgo.getDynamicQuestionAiJob(jobId);
    if (!job) throw new Error("The AI answer job could not be found.");
    if (!["queued", "running", "paused"].includes(job.status)) return job;
    await new Promise(resolve => window.setTimeout(resolve, 500));
  }
}

export function QuizStaticReviewPanel({
  locale,
  record,
  preview,
  dynamicPreview,
  manifestPath,
  hasSourcePdf,
  supportedLanguages,
  aiContext,
  aiRoute,
  copy,
  reviewPending,
  reviewDisabled,
  onToggleReviewed,
  onSave,
  onAdvancedEdit,
}: {
  locale: "en" | "vi";
  record: ContestQuizQuestionRecord;
  preview: GeneratedQuestion;
  dynamicPreview?: GeneratedQuestion;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  aiContext: Record<string, unknown>;
  aiRoute: string;
  copy: StaticReviewCopy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  onToggleReviewed(): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  onAdvancedEdit(record: ContestQuizQuestionRecord): void;
}) {
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [answerJobId, setAnswerJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(null);
    setError(null);
    setAnswerJobId(null);
  }, [record.question_no]);
  useEffect(() => {
    let active = true;
    const requestedJobId = new URLSearchParams(window.location.search).get("aiJob");
    void window.getgo.getDynamicQuestionAiJobs().then(({ jobs }) => {
      if (!active) return;
      const job = requestedJobId
        ? jobs.find(item => item.id === requestedJobId)
        : jobs.find(item => item.operation === "answer" && item.input.route === aiRoute
          && item.status === "completed" && item.draftStatus === "pending");
      if (!job || job.operation !== "answer" || job.status !== "completed" || !job.result) return;
      setDraft(applyAiAnswer(structuredClone(record), job.result as StaticQuestionAnswerResult));
      setAnswerJobId(job.id);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [aiRoute, record]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const reflectDynamic = () => {
    if (!dynamicPreview) return;
    setDraft((current) => reflectDynamicIntoExistingStaticFields(
      record,
      current ?? structuredClone(record),
      dynamicPreview.question,
    ));
    setError(null);
  };
  const save = async (next: ContestQuizQuestionRecord) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      if (answerJobId) await window.getgo.resolveDynamicQuestionAiJobDraft(answerJobId, "saved");
      setDraft(null);
      setAnswerJobId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  const answerWithAi = async () => {
    if (answering) return;
    setAnswering(true);
    setError(null);
    try {
      const base = draft ?? structuredClone(record);
      const queued = await window.getgo.startDynamicQuestionAiJob({
        operation: "answer",
        question: base,
        context: aiContext,
        instructions: "",
        route: aiRoute,
        manifestPath,
      });
      const completed = await waitForAiAnswer(queued.id);
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI answer job failed without a result.");
      setDraft(applyAiAnswer(base, completed.result as StaticQuestionAnswerResult));
      setAnswerJobId(completed.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setAnswering(false);
    }
  };
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{copy.staticQuestion}</h2>
        <span className="question-preview-actions">
          {draft ? (
            <>
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => {
                if (answerJobId) void window.getgo.resolveDynamicQuestionAiJobDraft(answerJobId, "discarded");
                setDraft(null); setAnswerJobId(null); setError(null);
              }} />
              <ui.Button variant="icon" title={copy.reflectDynamicQuestion} aria-label={copy.reflectDynamicQuestion} icon={<RefreshCw size={16} />} disabled={saving || !dynamicPreview} onClick={reflectDynamic} />
              <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={() => onAdvancedEdit(draft)} />
              <ui.Button variant="icon" color="primary" title={copy.aiAnswer} aria-label={copy.aiAnswer} icon={<Sparkles size={16} />} loading={answering} disabled={saving} onClick={() => void answerWithAi()} />
              <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!dirty} onClick={() => void save(draft)} />
            </>
          ) : (
            <>
              <QuizReviewToggle reviewed={Boolean(record.reviewStages?.static)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markStaticReviewed} pendingLabel={copy.markStaticPending} onToggle={onToggleReviewed} />
              <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={() => setDraft(structuredClone(record))} />
            </>
          )}
        </span>
      </header>
      <div className="quiz-review-panel-content">
        {error && <ui.ErrorFrame message={error} />}
        {draft
          ? <QuestionInlinePreviewEditor draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} />
          : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={preview.question} params={preview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} choiceLayout="horizontal" density="compact" />}
      </div>
    </section>
  );
}
