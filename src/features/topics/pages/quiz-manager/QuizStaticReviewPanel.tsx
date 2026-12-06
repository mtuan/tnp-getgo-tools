import { ConversationCommandSuggestions } from "../../../ai/components/ConversationCommandSuggestions";
import { useConversationComposerNavigation } from "../../../ai/components/useConversationComposerNavigation";
import { InlineSymbolHeaderAction } from "../../../../shared/ui/InlineSymbolHeaderAction";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, History, Pencil, Save, SlidersHorizontal, Sparkles, Square, X } from "lucide-react";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { applyAiAnswer } from "../../../quiz-editor/domain/apply-ai-answer";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";
import { QuestionAiConversation } from "./QuestionAiConversation";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import { clearConversationCommand, clearsConversation, conversationCommands } from "../../../ai/domain/conversation-commands";
import { StaticReviewHistoryDialog } from "../../../quiz-editor/components/StaticReviewHistoryDialog";
import { undoStaticReviewFields } from "../../../quiz-editor/domain/static-review-undo";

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
  noteAction,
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
  onToggleReviewed?(): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  onAdvancedEdit?(record: ContestQuizQuestionRecord): void;
  onLocateQuestion(): void;
  noteAction?: import("react").ReactNode;
}) {
  const toast = ui.useToast();
  const questionHeading = copy.questionLabel.replace("{number}", String(record.question_no));
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [aiOptions, setAiOptions] = useState<ui.FormValues | null>(null);
  const [answering, setAnswering] = useState(false);
  const [stoppingJob, setStoppingJob] = useState(false);
  const [answerJobId, setAnswerJobId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const clearKey = `static-ai-cleared:${aiRoute}`;
  const [clearedAt, setClearedAt] = useState(() => readPreference(clearKey, 0));
  const [conversationJobs, setConversationJobs] = useState<DynamicQuestionAiJob[]>([]);
  const visibleConversationJobs = conversationJobs.filter(job => Date.parse(job.createdAt) > clearedAt);
  const activeConversationJob = conversationJobs.filter(job => ["queued", "running", "paused"].includes(job.status)).at(-1);
  const conversationCopy = (locale === "vi" ? vi : en).quizCompare;
  const pendingStaticReviewHistory = record.staticReviewHistory?.filter(entry => !entry.reviewedAt) ?? [];
  const appliedJobs = useRef(new Set<string>());
  const [commandsDismissed, setCommandsDismissed] = useState(false);
  const [reviewHistoryOpen, setReviewHistoryOpen] = useState(false);
  const composerRef = useRef<HTMLDivElement>(null);
  const insertCommand = (name: string) => {
    setAiOptions(current => current ? { ...current, comment: `${name} ` } : current);
    window.requestAnimationFrame(() => {
      const input = composerRef.current?.querySelector("textarea");
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  const commandText = String(aiOptions?.comment ?? "");
  const suggestedCommands = !commandsDismissed && /^\/[^\s]*$/.test(commandText)
    ? [...conversationCommands, clearConversationCommand].filter(command =>
      command.name.startsWith(commandText) && !clearsConversation(commandText)) : [];
  const requestHistory = visibleConversationJobs.map(job => job.input.instructions).filter(Boolean);
  const composerNavigation = useConversationComposerNavigation({
    value: commandText,
    history: requestHistory,
    commandCount: suggestedCommands.length,
    onValueChange: value => setAiOptions(current => current ? { ...current, comment: value } : current),
  });
  useEffect(() => {
    let active = true;
    const refresh = () => void loadAnswerJobs().then(({ jobs }) => {
      if (!active) return;
      const matching = jobs.filter(job => job.operation === "answer" && job.input.route === aiRoute)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setConversationJobs(matching);
      const completed = matching.filter(job => job.status === "completed" && job.draftStatus === "pending" && job.result).at(-1);
      if (completed && !appliedJobs.current.has(completed.id)) {
        const next = applyAiAnswer(structuredClone(completed.input.question) as ContestQuizQuestionRecord, completed.result as StaticQuestionAnswerResult);
        appliedJobs.current.add(completed.id);
        setDraft(next);
        setAnswerJobId(completed.id);
        toast.show({ title: `${questionHeading} · ${(locale === "vi" ? vi : en).quizCompare.aiConversationDraftReady}`,
          action: { label: copy.goToQuestion.replace("{question}", questionHeading), onSelect: onLocateQuestion } });
      }
    }).catch(cause => { if (active) setError(String(cause)); });
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [aiRoute, loadAnswerJobs]);
  useEffect(() => {
    setDraft(null);
    setAiOptions(null);
    setError(null);
    setAnswerJobId(null);
    setAttachments([]);
    setConversationJobs([]);
    setClearedAt(readPreference(clearKey, 0));
  }, [record.question_no, clearKey]);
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
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [aiRoute, loadAnswerJobs, record]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const save = async (next: ContestQuizQuestionRecord) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      const jobToResolve = answerJobId ?? conversationJobs.at(-1)?.id;
      if (jobToResolve) await window.getgo.resolveDynamicQuestionAiJobDraft(jobToResolve, "saved");
      setConversationJobs([]);
      setDraft(null);
      setAnswerJobId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  const answerWithAi = async () => {
    if (answering || stoppingJob || activeConversationJob || !aiOptions) return;
    const { solveQuestion, updateText, fixImages, comment } = aiOptions;
    if (clearsConversation(String(comment ?? ""))) {
      const timestamp = Date.now();
      writePreference(clearKey, timestamp);
      setClearedAt(timestamp);
      setAiOptions(current => current ? { ...current, comment: "" } : current);
      setAttachments([]);
      setError(null);
      return;
    }
    const instructions = String(comment ?? "").trim() || (attachments.length ? "Please inspect the attached images in the context of this conversation." : "");
    const reviseText = updateText === true || (!solveQuestion && !fixImages && Boolean(instructions));
    if (!solveQuestion && !reviseText && !fixImages) return;
    const action = { label: copy.goToQuestion.replace("{question}", questionHeading), onSelect: onLocateQuestion };
    setAnswering(true);
    setError(null);
    try {
      const base = draft ?? structuredClone(record);
      const queued = await window.getgo.startDynamicQuestionAiJob({
        operation: "answer",
        question: base,
        context: { ...aiContext, conversationMode: true, locale, attachedImages: attachments, conversation: visibleConversationJobs.map(job => ({
          request: job.input.instructions, status: job.status, response: job.result, error: job.error,
        })) },
        instructions,
        solveQuestion: solveQuestion === true,
        updateText: reviseText,
        fixImages: fixImages === true,
        route: aiRoute,
        manifestPath,
      });
      setAiOptions(current => current ? { ...current, comment: "" } : current);
      setAttachments([]);
      setConversationJobs(current => [...current.filter(job => job.id !== queued.id), queued]);
      const completed = await waitForAiAnswer(queued.id);
      if (completed.status === "cancelled") return;
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI answer job failed without a result.");
      const next = applyAiAnswer(base, completed.result as StaticQuestionAnswerResult);
      if (!appliedJobs.current.has(completed.id)) {
        appliedJobs.current.add(completed.id);
        setDraft(next);
        toast.show({ title: `${questionHeading} · ${(locale === "vi" ? vi : en).quizCompare.aiConversationDraftReady}`, action });
      }
      setAnswerJobId(completed.id);
      setConversationJobs(current => [...current.filter(job => job.id !== completed.id), completed]);
    } catch (cause) {
      const description = cause instanceof Error ? cause.message : String(cause);
      setError(description);
      if (fixImages === true) toast.show({ title: copy.aiFixImagesFailed.replace("{question}", questionHeading), description, variant: "error", action });
    } finally {
      setAnswering(false);
    }
  };
  const stopConversationJob = async (id: string) => {
    if (stoppingJob) return;
    setStoppingJob(true);
    setError(null);
    try {
      await window.getgo.cancelBackgroundJob(id);
      const job = await window.getgo.getDynamicQuestionAiJob(id);
      if (job) setConversationJobs(current => current.map(item => item.id === id ? job : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStoppingJob(false);
    }
  };
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{listMode ? questionHeading : copy.staticQuestion}{(answering || conversationJobs.some(job => ["queued", "running"].includes(job.status))) && <span className="question-ai-heading-progress" role="status" aria-label={(locale === "vi" ? vi : en).quizCompare.aiConversationWorking}><span className="mini-spinner" aria-hidden="true" /></span>}</h2>
        <span className="question-preview-actions">
          {noteAction}
          {draft ? (
            <>
              <InlineSymbolHeaderAction />
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => {
                const jobToResolve = answerJobId ?? conversationJobs.at(-1)?.id;
                if (jobToResolve) void window.getgo.resolveDynamicQuestionAiJobDraft(jobToResolve, "discarded");
                setConversationJobs([]);
                setDraft(null); setAnswerJobId(null); setError(null);
              }} />
              {onAdvancedEdit && <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={() => onAdvancedEdit(draft)} />}
              <ui.Button variant="icon" color="primary" title={copy.aiAnswer} aria-label={copy.aiAnswer} icon={<Sparkles size={16} />} disabled={saving} onClick={() => setAiOptions({ comment: "" })} />
              <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!dirty} onClick={() => void save(draft)} />
            </>
          ) : (
            <>
              {!record.reviewStages?.static && pendingStaticReviewHistory.length > 0 && <ui.Button
                variant="icon"
                color="warning"
                title={conversationCopy.staticReviewHistoryAction}
                aria-label={conversationCopy.staticReviewHistoryAction}
                icon={<History size={16} />}
                onClick={() => setReviewHistoryOpen(true)}
              />}
              {onToggleReviewed && <QuizReviewToggle reviewed={Boolean(record.reviewStages?.static)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markStaticReviewed} pendingLabel={copy.markStaticPending} onToggle={onToggleReviewed} />}
              <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={() => setDraft(structuredClone(record))} />
            </>
          )}
        </span>
      </header>
      <div className="quiz-review-panel-content">
        {error && <ui.ErrorFrame message={error} />}
        {draft
          ? <QuestionInlinePreviewEditor showHeading={!listMode} draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} />
          : <ui.QuestionReviewPreview heading={listMode ? undefined : questionHeading} explanationPreferenceKey={listMode ? `static-review-explanation:${aiRoute}` : undefined} question={preview.question} params={preview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />}
      </div>
      {aiOptions && <ui.DialogFrame className="question-ai-chat" presentation="drawer" title={`${questionHeading} · ${(locale === "vi" ? vi : en).quizCompare.aiConversationTitle}`} busy={false} error={error}
        submitLabel={copy.aiRun} submitDisabled={answering || Boolean(activeConversationJob) || stoppingJob || (!aiOptions.solveQuestion && !aiOptions.updateText && !aiOptions.fixImages && !String(aiOptions.comment ?? "").trim())}
        onClose={() => setAiOptions(null)} onSubmit={() => void answerWithAi()}
        footer={<div ref={composerRef} className="question-ai-composer" onKeyDown={event => {
          if (event.target instanceof HTMLTextAreaElement && suggestedCommands.length) {
            if (event.key === "Escape") { event.preventDefault(); setCommandsDismissed(true); return; }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const offset = event.key === "ArrowDown" ? 1 : -1;
              composerNavigation.selectAdjacentCommand(offset);
              return;
            }
            if (event.key === "Tab" || (event.key === "Enter" && !event.metaKey && !event.nativeEvent.isComposing)) {
              event.preventDefault();
              insertCommand(suggestedCommands[composerNavigation.selectedCommandIndex]?.name ?? suggestedCommands[0].name);
              return;
            }
          }
          if (event.target instanceof HTMLTextAreaElement && (event.key === "ArrowUp" || event.key === "ArrowDown")
            && composerNavigation.navigateHistory(event.key === "ArrowUp" ? -1 : 1, event.target)) {
            event.preventDefault();
            return;
          }
          if (event.target instanceof HTMLTextAreaElement && event.key === "Enter" && !event.nativeEvent.isComposing && !event.metaKey) {
            event.preventDefault();
            void answerWithAi();
          }
        }} onPaste={event => {
          const files = Array.from(event.clipboardData.items).filter(item => item.type.startsWith("image/")).map(item => item.getAsFile()).filter((file): file is File => Boolean(file));
          if (!files.length) return;
          event.preventDefault();
          for (const file of files.slice(0, 4)) {
            if (file.size > 10 * 1024 * 1024) continue;
            const reader = new FileReader();
            reader.onload = () => setAttachments(current => [...current, String(reader.result)].slice(0, 4));
            reader.readAsDataURL(file);
          }
        }}>
        <ConversationCommandSuggestions commands={suggestedCommands} locale={locale}
          selectedIndex={composerNavigation.selectedCommandIndex} onSelect={insertCommand} />
        {attachments.length > 0 && <div className="question-ai-attachments">{attachments.map((source, index) => <div key={index}>
          <ui.Image src={source} alt={copy.aiResponsePayload} />
          <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={14} />} onClick={() => setAttachments(current => current.filter((_, item) => item !== index))} />
        </div>)}</div>}
        <ui.Form values={aiOptions} fields={[
          { name: "comment", type: "textarea", placeholder: copy.aiOptionalComment, autoCompact: true },
        ]} onChange={(name, value) => {
          setCommandsDismissed(false); composerNavigation.resetHistory();
          setAiOptions(current => current ? { ...current, [name]: value } : current);
        }} />
        <ui.Button
          variant="icon"
          title={activeConversationJob ? conversationCopy.aiConversationStop : copy.aiRun}
          aria-label={activeConversationJob ? conversationCopy.aiConversationStop : copy.aiRun}
          icon={activeConversationJob ? <Square size={20} /> : <ArrowUp size={20} />}
          disabled={activeConversationJob ? stoppingJob : answering || stoppingJob || (!aiOptions.solveQuestion && !aiOptions.updateText && !aiOptions.fixImages && !String(aiOptions.comment ?? "").trim())}
          onClick={() => void (activeConversationJob ? stopConversationJob(activeConversationJob.id) : answerWithAi())}
        />
        </div>}>
        <QuestionAiConversation locale={locale} jobs={visibleConversationJobs} manifestPath={manifestPath} supportedLanguages={supportedLanguages}>{null}</QuestionAiConversation>
      </ui.DialogFrame>}
      {reviewHistoryOpen && !record.reviewStages?.static && pendingStaticReviewHistory.length > 0 && <StaticReviewHistoryDialog
        history={pendingStaticReviewHistory}
        locale={locale}
        onClose={() => setReviewHistoryOpen(false)}
        onUndo={async (entry, paths) => {
          await onSave(undoStaticReviewFields(record, entry, paths));
          setReviewHistoryOpen(false);
        }}
      />}
    </section>
  );
}
