import { useEffect, useState } from "react";
import { Eye, Pencil, RefreshCw, Save, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { applyAiAnswer } from "../../../quiz-editor/domain/apply-ai-answer";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";
import { reflectDynamicIntoExistingStaticFields } from "../../../quiz-editor/domain/reflect-dynamic-static-fields";
import { StaticQuestionAiResultDialog } from "./StaticQuestionAiResultDialog";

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
  aiSolveQuestion: string;
  aiUpdateText: string;
  aiFixImages: string;
  aiSolveQuestionHint: string;
  aiUpdateTextHint: string;
  aiFixImagesHint: string;
  aiFixImagesCompleted: string;
  aiFixImagesFailed: string;
  goToQuestion: string;
  aiOptionalComment: string;
  aiRun: string;
  aiViewResponse: string;
  aiResponseReceived: string;
  aiResponsePayload: string;
  aiResponseJson: string;
};

const loadDefaultAnswerJobs = () => window.getgo.getDynamicQuestionAiJobs();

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
  listMode = false,
  loadAnswerJobs = loadDefaultAnswerJobs,
  reviewPending,
  reviewDisabled,
  onToggleReviewed,
  onSave,
  onAdvancedEdit,
  onLocateQuestion,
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
  listMode?: boolean;
  loadAnswerJobs?: typeof loadDefaultAnswerJobs;
  reviewPending: boolean;
  reviewDisabled: boolean;
  onToggleReviewed(): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  onAdvancedEdit(record: ContestQuizQuestionRecord): void;
  onLocateQuestion(): void;
}) {
  const toast = ui.useToast();
  const questionHeading = copy.questionLabel.replace("{number}", String(record.question_no));
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiOptions, setAiOptions] = useState<ui.FormValues | null>(null);
  const [answering, setAnswering] = useState(false);
  const [answerJobId, setAnswerJobId] = useState<string | null>(null);
  const [answerResultJob, setAnswerResultJob] = useState<DynamicQuestionAiJob | null>(null);
  const [answerResultOpen, setAnswerResultOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(null);
    setAiOptions(null);
    setError(null);
    setAnswerJobId(null);
    setAnswerResultJob(null);
    setAnswerResultOpen(false);
  }, [record.question_no]);
  useEffect(() => {
    let active = true;
    const requestedJobId = new URLSearchParams(window.location.search).get("aiJob");
    void loadAnswerJobs().then(({ jobs }) => {
      if (!active) return;
      const job = requestedJobId
        ? jobs.find(item => item.id === requestedJobId && item.input.route === aiRoute)
        : jobs.find(item => item.operation === "answer" && item.input.route === aiRoute
          && item.status === "completed" && item.draftStatus === "pending");
      if (!job || job.operation !== "answer" || job.status !== "completed" || !job.result) return;
      setDraft(applyAiAnswer(structuredClone(record), job.result as StaticQuestionAnswerResult));
      setAnswerJobId(job.id);
      setAnswerResultJob(job);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [aiRoute, loadAnswerJobs, record]);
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
    if (answering || !aiOptions) return;
    const { solveQuestion, updateText, fixImages, comment } = aiOptions;
    const instructions = String(comment ?? "").trim();
    const reviseText = updateText === true || (!solveQuestion && !fixImages && Boolean(instructions));
    if (!solveQuestion && !reviseText && !fixImages) return;
    const action = { label: copy.goToQuestion.replace("{question}", questionHeading), onSelect: onLocateQuestion };
    setAiOptions(null);
    setAnswering(true);
    setError(null);
    try {
      const base = draft ?? structuredClone(record);
      const queued = await window.getgo.startDynamicQuestionAiJob({
        operation: "answer",
        question: base,
        context: aiContext,
        instructions,
        solveQuestion: solveQuestion === true,
        updateText: reviseText,
        fixImages: fixImages === true,
        route: aiRoute,
        manifestPath,
      });
      const completed = await waitForAiAnswer(queued.id);
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI answer job failed without a result.");
      setDraft(applyAiAnswer(base, completed.result as StaticQuestionAnswerResult));
      setAnswerJobId(completed.id);
      setAnswerResultJob(completed);
      setAnswerResultOpen(true);
      if (fixImages === true) toast.show({ title: copy.aiFixImagesCompleted.replace("{question}", questionHeading), action });
    } catch (cause) {
      const description = cause instanceof Error ? cause.message : String(cause);
      setError(description);
      if (fixImages === true) toast.show({ title: copy.aiFixImagesFailed.replace("{question}", questionHeading), description, variant: "error", action });
    } finally {
      setAnswering(false);
    }
  };
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{listMode ? questionHeading : copy.staticQuestion}</h2>
        <span className="question-preview-actions">
          {draft ? (
            <>
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => {
                if (answerJobId) void window.getgo.resolveDynamicQuestionAiJobDraft(answerJobId, "discarded");
                setDraft(null); setAnswerJobId(null); setAnswerResultJob(null); setAnswerResultOpen(false); setError(null);
              }} />
              <ui.Button variant="icon" title={copy.reflectDynamicQuestion} aria-label={copy.reflectDynamicQuestion} icon={<RefreshCw size={16} />} disabled={saving || !dynamicPreview} onClick={reflectDynamic} />
              <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={() => onAdvancedEdit(draft)} />
              {answerResultJob && <ui.Button variant="icon" title={copy.aiViewResponse} aria-label={copy.aiViewResponse} icon={<Eye size={16} />} disabled={saving} onClick={() => setAnswerResultOpen(true)} />}
              <ui.Button variant="icon" color="primary" title={copy.aiAnswer} aria-label={copy.aiAnswer} icon={<Sparkles size={16} />} loading={answering} disabled={saving} onClick={() => setAiOptions({ solveQuestion: false, updateText: false, fixImages: false, comment: "" })} />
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
          ? <QuestionInlinePreviewEditor showHeading={!listMode} draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} />
          : <ui.QuestionPreview heading={listMode ? undefined : questionHeading} explanationPreferenceKey={listMode ? `static-review-explanation:${aiRoute}` : undefined} question={preview.question} params={preview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} choiceLayout="horizontal" density="compact" />}
      </div>
      {aiOptions && <ui.DialogFrame className="quiz-static-ai-dialog" presentation="modal" title={copy.aiAnswer} busy={false} error={null}
        submitLabel={copy.aiRun} submitDisabled={!aiOptions.solveQuestion && !aiOptions.updateText && !aiOptions.fixImages && !String(aiOptions.comment ?? "").trim()}
        onClose={() => setAiOptions(null)} onSubmit={() => void answerWithAi()}>
        <ui.Form values={aiOptions} fields={[
          { name: "comment", type: "textarea", label: copy.aiOptionalComment, autoCompact: true },
          { name: "solveQuestion", type: "toggle", presentation: "row", label: copy.aiSolveQuestion, helper: copy.aiSolveQuestionHint },
          { name: "updateText", type: "toggle", presentation: "row", label: copy.aiUpdateText, helper: copy.aiUpdateTextHint },
          { name: "fixImages", type: "toggle", presentation: "row", label: copy.aiFixImages, helper: copy.aiFixImagesHint, disabled: !hasSourcePdf },
        ]} onChange={(name, value) => setAiOptions(current => current ? { ...current, [name]: value } : current)} />
      </ui.DialogFrame>}
      {answerResultOpen && answerResultJob && <StaticQuestionAiResultDialog
        locale={locale}
        job={answerResultJob}
        responseLabel={copy.aiResponsePayload}
        jsonLabel={copy.aiResponseJson}
        successSummary={copy.aiResponseReceived}
        operationLabel={copy.aiAnswer}
        onClose={() => setAnswerResultOpen(false)}
      />}
    </section>
  );
}
