import { QuestionHeading } from "../../../quiz-editor/components/QuestionHeading";
import { QuestionAiConversation } from "../../../ai/components/QuestionAiConversation";
import { normalizeOtherChoiceAnswer } from "../../../quiz-editor/domain/question-other-choice";
import { InlineInsertHeaderAction } from "../../../../shared/ui/InlineInsertHeaderAction";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Pencil, Save, Sparkles, X } from "lucide-react";
import { contentValuesEqual } from "../../../quiz-editor/domain/question-comparison";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { useQuizNormalizationTarget, type QuizNormalizationTargets } from "./QuizNormalizeQuestions";
import { useSearchHighlights, type QuestionSearchPreview } from "./QuizSearchReplace";
import { applyAiAnswer } from "../../../quiz-editor/domain/apply-ai-answer";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionTestButton } from "../../../quiz-editor/components/QuestionTestButton";
import { QuestionInlinePreviewEditor, type InlineImageChooser, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";
import { ImagesKeptAsDraft, StaticQuestionAiTurns } from "./QuestionAiConversation";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import { sameConversationJobs } from "../../../ai/domain/same-conversation-jobs";
import { clearConversationCommand, clearsConversation, contextConversationCommands, conversationCommands, findContextConversationCommand } from "../../../ai/domain/conversation-commands";
import { StaticReviewHistoryDialog } from "../../../quiz-editor/components/StaticReviewHistoryDialog";
import { undoStaticReviewFields } from "../../../quiz-editor/domain/static-review-undo";
import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";

type StaticReviewCopy = InlineQuestionEditorCopy & {
  staticQuestion: string;
  editQuestion: string;
  questionLabel: string;
  markStaticReviewed: string;
  markStaticPending: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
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
  normalizationTargets,
  loadAnswerJobs = loadDefaultAnswerJobs,
  reviewPending,
  reviewDisabled,
  onToggleReviewed,
  onSave,
  onReload,
  onLocateQuestion,
  noteAction,
  resetAction,
  searchAction,
  headingBadge,
  draftHeadingBadge,
  label,
  settingsAction,
  syncAction,
  heading,
  textOnly = false,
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
  normalizationTargets?: QuizNormalizationTargets;
  loadAnswerJobs?: typeof loadDefaultAnswerJobs;
  reviewPending: boolean;
  reviewDisabled: boolean;
  onToggleReviewed?(advanceToNextUnreviewed: boolean): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  /** Reads the saved question again, after a job saved its new images into it. */
  onReload(): Promise<void>;
  onLocateQuestion(): void;
  noteAction?: import("react").ReactNode;
  resetAction?: import("react").ReactNode;
  /** Search-and-replace header action (shown while not editing inline); its preview replaces the panel's question. */
  searchAction?(onPreview: (preview: QuestionSearchPreview | null) => void): import("react").ReactNode;
  /** Above the question text: the context question this question uses. */
  /** A slim line at the top of the content, e.g. the context a question uses. */
  headingBadge?: import("react").ReactNode;
  /** Replaces headingBadge while editing inline; `update` changes the draft (e.g. removes its context). */
  draftHeadingBadge?(draft: ContestQuizQuestionRecord, update: (next: ContestQuizQuestionRecord) => void): import("react").ReactNode;
  /** Replaces "Question N" in toasts and titles (a context question is "Context A"). */
  label?: string;
  /** The header's question settings action (the gear), shown while not editing inline. */
  settingsAction?: import("react").ReactNode;
  /** The header's "ignore when syncing" action, after the review tick; shown while not editing inline. */
  syncAction?: import("react").ReactNode;
  /** Replaces the "Question N" heading (a context question is "Context A"). */
  heading?: import("react").ReactNode;
  /** Text and images only: no answer area and no AI actions (a context question). */
  textOnly?: boolean;
}) {
  const toast = ui.useToast();
  const questionHeading = label ?? copy.questionLabel.replace("{number}", String(record.question_no));
  const numberedHeading = label ?? <QuestionHeading number={record.question_no} question={record} locale={locale} />;
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [searchPreview, setSearchPreview] = useState<QuestionSearchPreview | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const chooseInlineImage = useRef<InlineImageChooser | null>(null);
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
  // Memoized so the chat turns (memo) are not rebuilt on every keystroke in the composer.
  const visibleConversationJobs = useMemo(() => conversationJobs.filter(job => Date.parse(job.createdAt) > clearedAt), [conversationJobs, clearedAt]);
  const activeConversationJob = conversationJobs.filter(job => ["queued", "running", "paused"].includes(job.status)).at(-1);
  const conversationCopy = (locale === "vi" ? vi : en).quizCompare;
  const draftReason = draft && conversationJobs.find(job => job.id === answerJobId && job.draftStatus === "pending")?.draftReason;
  const conversationLabel = textOnly ? conversationCopy.aiConversationTitle : copy.aiAnswer;
  const pendingStaticReviewHistory = record.staticReviewHistory?.filter(entry => !entry.reviewedAt) ?? [];
  const appliedJobs = useRef(new Set<string>());
  // Jobs seen running here: when one saves its images by itself, the question is read again.
  const watchedJobs = useRef(new Set<string>());
  const showSavedImages = useRef((_job: DynamicQuestionAiJob) => {});
  showSavedImages.current = job => void onReload().then(() => {
    const submitted = job.input.question as ContestQuizQuestionRecord;
    // Edits made while the job ran stay open, with the new images in them.
    setDraft(current => !current || contentValuesEqual(current, submitted) ? null
      : applyAiAnswer(structuredClone(current), job.result as StaticQuestionAnswerResult));
    toast.show({ title: `${questionHeading} · ${conversationCopy.aiImagesSaved}`, description: conversationCopy.aiImagesSavedDescription,
      action: { label: copy.goToQuestion.replace("{question}", questionHeading), onSelect: onLocateQuestion } });
  }).catch(cause => setError(cause instanceof Error ? cause.message : String(cause)));
  const [reviewHistoryOpen, setReviewHistoryOpen] = useState(false);
  const conversationCommandsFor = (text: string) => clearsConversation(text)
    ? [] : [...(textOnly ? contextConversationCommands : conversationCommands), clearConversationCommand];
  // The chat keeps the typed text to itself, so typing never draws this card.
  const canSubmitConversation = (text: string) => textOnly
    ? Boolean(findContextConversationCommand(text)) || clearsConversation(text)
    : Boolean(aiOptions?.solveQuestion || aiOptions?.updateText || aiOptions?.fixImages || text.trim() || attachments.length);
  const requestHistory = visibleConversationJobs.map(job => job.input.instructions).filter(Boolean);
  useEffect(() => {
    let active = true;
    const refresh = () => void loadAnswerJobs().then(({ jobs }) => {
      if (!active) return;
      const matching = jobs.filter(job => job.operation === "answer" && job.input.route === aiRoute)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      // This runs every second on every card: an unchanged list is kept, so its card and chat aren't drawn again.
      setConversationJobs(current => sameConversationJobs(current, matching) ? current : matching);
      for (const job of matching) {
        if (["queued", "running", "paused"].includes(job.status)) watchedJobs.current.add(job.id);
        else if (watchedJobs.current.delete(job.id) && job.autoSaved) showSavedImages.current(job);
      }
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
    setSearchPreview(null);
    setAiOptions(null);
    setError(null);
    setAnswerJobId(null);
    setAttachments([]);
    setConversationJobs([]);
    setClearedAt(readPreference(clearKey, 0));
  }, [record.question_no, clearKey]);
  // Auto-open an AI-converted draft only once per question, so a successful save
  // (which refreshes `record`) doesn't immediately reopen inline edit mode.
  const autoOpenedDraftFor = useRef<string | null>(null);
  useEffect(() => {
    const key = `${aiRoute}#${record.question_no}`;
    if (autoOpenedDraftFor.current === key) return;
    autoOpenedDraftFor.current = key;
    const answer = normalizeOtherChoiceAnswer(record.answer);
    // Only open edit mode when there is an actual pending change to save.
    if (record.aiResponse && answer !== record.answer)
      setDraft({ ...structuredClone(record), answer });
  }, [record, aiRoute]);
  useEffect(() => {
    let active = true;
    const requestedJobId = new URLSearchParams(window.location.search).get("aiJob");
    void loadAnswerJobs().then(({ jobs }) => {
      if (!active) return;
      const job = requestedJobId
        ? jobs.find(item => item.id === requestedJobId && item.input.route === aiRoute)
        : jobs.find(item => item.operation === "answer" && item.input.route === aiRoute
          && item.status === "completed" && item.draftStatus === "pending");
      // Opened from the job: show the refused result with its reasons.
      if (requestedJobId && job?.rejected) setAiOptions(current => current ?? { comment: "" });
      if (!job || job.operation !== "answer" || job.status !== "completed" || !job.result) return;
      if (appliedJobs.current.has(job.id)) return;
      appliedJobs.current.add(job.id);
      setDraft(applyAiAnswer(structuredClone(record), job.result as StaticQuestionAnswerResult));
      setAnswerJobId(job.id);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [aiRoute, loadAnswerJobs, record]);
  const dirty = Boolean(draft && !contentValuesEqual(draft, record));
  useQuizNormalizationTarget(normalizationTargets, String(record.question_no), () => Boolean(saving || draft));
  const shownPreview = searchPreview && !draft ? questionService.loadStatic(searchPreview.record) : preview;
  useSearchHighlights(contentRef, searchPreview && !draft ? searchPreview.highlights : undefined);
  const save = async (next: ContestQuizQuestionRecord) => {
    setSaving(true);
    setError(null);
    try {
      const normalizeEditedText = (value: unknown, previous: unknown) =>
        typeof value === "string" && value !== previous ? normalizeQuestionText(value) : value;
      const explanation = next.explanation as Record<string, unknown> | undefined;
      const previousExplanation = record.explanation as Record<string, unknown> | undefined;
      await onSave({
        ...next,
        text_en: normalizeEditedText(next.text_en, record.text_en),
        text_vn: normalizeEditedText(next.text_vn, record.text_vn),
        ...(explanation && typeof explanation === "object" && !Array.isArray(explanation) ? {
          explanation: {
            ...explanation,
            en: normalizeEditedText(explanation.en, previousExplanation?.en),
            vi: normalizeEditedText(explanation.vi, previousExplanation?.vi),
          },
        } : {}),
      });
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
  const answerWithAi = async (options: ui.FormValues, images = attachments, clearText = () => {}) => {
    if (answering || stoppingJob || activeConversationJob) return;
    const { solveQuestion, updateText, fixImages, comment } = options;
    if (clearsConversation(String(comment ?? ""))) {
      const timestamp = Date.now();
      writePreference(clearKey, timestamp);
      setClearedAt(timestamp);
      clearText();
      setAttachments([]);
      setError(null);
      return;
    }
    const instructions = String(comment ?? "").trim() || (images.length ? "Please inspect the attached images in the context of this conversation." : "");
    if (textOnly && !findContextConversationCommand(instructions)) return;
    const reviseText = !textOnly && (updateText === true || (!solveQuestion && !fixImages && Boolean(instructions)));
    if (!textOnly && !solveQuestion && !reviseText && !fixImages) return;
    const action = { label: copy.goToQuestion.replace("{question}", questionHeading), onSelect: onLocateQuestion };
    setAnswering(true);
    setError(null);
    try {
      const base = draft ?? structuredClone(record);
      const queued = await window.getgo.startDynamicQuestionAiJob({
        operation: "answer",
        question: base,
        context: { ...aiContext, conversationMode: true, locale, attachedImages: images, conversation: visibleConversationJobs.map(job => ({
          request: job.input.instructions, status: job.status, response: job.result, error: job.error,
        })) },
        instructions,
        solveQuestion: !textOnly && solveQuestion === true,
        updateText: reviseText,
        fixImages: !textOnly && fixImages === true,
        route: aiRoute,
        manifestPath,
      });
      watchedJobs.current.add(queued.id);
      clearText();
      setAttachments([]);
      setConversationJobs(current => [...current.filter(job => job.id !== queued.id), queued]);
      const completed = await waitForAiAnswer(queued.id);
      if (completed.status === "cancelled") return;
      if (completed.status !== "completed" || !completed.result)
        throw new Error(completed.error ?? "AI answer job failed without a result.");
      setConversationJobs(current => [...current.filter(job => job.id !== completed.id), completed]);
      if (completed.draftStatus !== "pending") return;
      const next = applyAiAnswer(base, completed.result as StaticQuestionAnswerResult);
      if (!appliedJobs.current.has(completed.id)) {
        appliedJobs.current.add(completed.id);
        setDraft(next);
        toast.show({ title: `${questionHeading} · ${(locale === "vi" ? vi : en).quizCompare.aiConversationDraftReady}`, action });
      }
      setAnswerJobId(completed.id);
    } catch (cause) {
      const description = cause instanceof Error ? cause.message : String(cause);
      setError(description);
      if (fixImages === true) toast.show({ title: copy.aiFixImagesFailed.replace("{question}", questionHeading), description, variant: "error", action });
    } finally {
      setAnswering(false);
    }
  };
  // The turns are memoized, so they get functions that stay the same and call the newest version.
  const turnActions = useRef({ apply: (_job: DynamicQuestionAiJob, _proposed: ContestQuizQuestionRecord) => {}, retry: (_job: DynamicQuestionAiJob) => {} });
  turnActions.current = {
    apply: (job, proposed) => {
      setDraft(proposed);
      setAnswerJobId(job.id);
      toast.show({ title: `${questionHeading} · ${(locale === "vi" ? vi : en).rejectedProposal.applied}` });
    },
    // The same request on the question as it is now, so that later edits are kept.
    retry: job => void answerWithAi({ comment: job.input.instructions, solveQuestion: job.input.solveQuestion === true,
      updateText: job.input.updateText === true, fixImages: job.input.fixImages === true },
      Array.isArray(job.input.context.attachedImages) ? job.input.context.attachedImages.filter((image): image is string => typeof image === "string") : []),
  };
  const applyRejected = useCallback((job: DynamicQuestionAiJob, proposed: ContestQuizQuestionRecord) => turnActions.current.apply(job, proposed), []);
  const retryJob = useCallback((job: DynamicQuestionAiJob) => turnActions.current.retry(job), []);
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
  const testAction = !textOnly && <QuestionTestButton locale={locale} supportedLanguages={supportedLanguages} record={draft ?? record} manifestPath={manifestPath}
    question={draft ? questionService.loadStatic(draft).question : shownPreview.question} />;
  const historyAction = !draft && !record.reviewStages?.static && pendingStaticReviewHistory.length > 0 && <ui.ActionMenuAction
    color="warning" attention label={conversationCopy.staticReviewHistoryAction} icon={<History size={16} />}
    onSelect={() => setReviewHistoryOpen(true)} />;
  const shownSearchAction = !draft && searchAction?.(setSearchPreview);
  // Only the review tick and the edit actions stay in the header; a context question being edited has nothing else.
  const hasMenuActions = Boolean(testAction || noteAction || resetAction || historyAction || shownSearchAction
    || (!draft && (settingsAction || syncAction)));
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{heading ?? (listMode ? numberedHeading : copy.staticQuestion)}{/* Not under the open chat: a spinner there makes the blur behind the chat repaint on every frame. */}
          {!aiOptions && (answering || conversationJobs.some(job => ["queued", "running"].includes(job.status))) && <span className="question-ai-heading-progress" role="status" aria-label={(locale === "vi" ? vi : en).quizCompare.aiConversationWorking}><span className="mini-spinner" aria-hidden="true" /></span>}</h2>
        <span className="question-preview-actions">
          {draft ? (
            <>
              <InlineInsertHeaderAction locale={locale} chooseImage={chooseInlineImage} />
              <ui.Button variant="icon" color="primary" title={conversationLabel} aria-label={conversationLabel} icon={<Sparkles size={16} />} disabled={saving} onClick={() => setAiOptions({ comment: "" })} />
              <span className="question-preview-actions-separator" role="separator" aria-orientation="vertical" />
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => {
                const jobToResolve = answerJobId ?? conversationJobs.at(-1)?.id;
                if (jobToResolve) void window.getgo.resolveDynamicQuestionAiJobDraft(jobToResolve, "discarded");
                setConversationJobs([]);
                setDraft(null); setAnswerJobId(null); setError(null);
              }} />
              <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!dirty} onClick={() => void save(draft)} />
            </>
          ) : (
            <>
              {onToggleReviewed && <QuizReviewToggle reviewed={Boolean(record.reviewStages?.static)} ignoredLabel={record.syncIgnored ? conversationCopy.syncIgnored : undefined} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markStaticReviewed} pendingLabel={copy.markStaticPending} onToggle={onToggleReviewed} />}
              <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={() => setDraft(structuredClone(record))} />
            </>
          )}
          {hasMenuActions && <ui.ActionMenu iconButton label={conversationCopy.moreActions} menuClassName="question-actions-menu">
            {testAction}{shownSearchAction}{!draft && settingsAction}{noteAction}{!draft && syncAction}{historyAction}{resetAction}
          </ui.ActionMenu>}
        </span>
      </header>
      <div ref={contentRef} className={`quiz-review-panel-content${searchPreview && !draft ? " is-search-preview" : ""}`}>
        {error && <ui.ErrorFrame message={error} />}
        {draftReason && <ImagesKeptAsDraft locale={locale} reason={draftReason} />}
        {draft && draftHeadingBadge ? draftHeadingBadge(draft, setDraft) : headingBadge}
        {draft
          ? <QuestionInlinePreviewEditor showHeading={!listMode && !heading} hideAnswer={textOnly} draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} chooseImageRef={chooseInlineImage} />
          : <ui.QuestionReviewPreview hideAnswer={textOnly} heading={listMode || heading ? undefined : numberedHeading} explanationPreferenceKey={listMode ? `static-review-explanation:${aiRoute}` : undefined} question={shownPreview.question} params={shownPreview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} />}
      </div>
      {aiOptions && <ui.DialogFrame className="question-ai-chat" presentation="drawer" title={`${questionHeading} · ${(locale === "vi" ? vi : en).quizCompare.aiConversationTitle}`} busy={false} error={error}
        hideFooter submitDisabled onClose={() => setAiOptions(null)} onSubmit={() => undefined}>
        <QuestionAiConversation
          locale={locale}
          history={requestHistory}
          commandsFor={conversationCommandsFor}
          busy={answering || Boolean(activeConversationJob)}
          canSubmit={canSubmitConversation}
          disabled={stoppingJob}
          stopDisabled={stoppingJob || !activeConversationJob}
          placeholder={textOnly ? conversationCopy.aiContextArtworkCommand : copy.aiOptionalComment}
          submitLabel={copy.aiRun}
          stopLabel={conversationCopy.aiConversationStop}
          logLabel={copy.aiResponsePayload}
          scrollKey={`${visibleConversationJobs.length}:${visibleConversationJobs.at(-1)?.status ?? ""}`}
          withinForm
          onSubmit={(text, clear) => void answerWithAi({ ...aiOptions, comment: text }, attachments, clear)}
          onStop={() => { if (activeConversationJob) void stopConversationJob(activeConversationJob.id); }}
          onPaste={event => {
            const files = Array.from(event.clipboardData.items).filter(item => item.type.startsWith("image/"))
              .map(item => item.getAsFile()).filter((file): file is File => Boolean(file));
            if (!files.length) return;
            event.preventDefault();
            for (const file of files.slice(0, 4)) {
              if (file.size > 10 * 1024 * 1024) continue;
              const reader = new FileReader();
              reader.onload = () => setAttachments(current => [...current, String(reader.result)].slice(0, 4));
              reader.readAsDataURL(file);
            }
          }}
          attachments={attachments.length > 0 && <div className="question-ai-attachments">{attachments.map((source, index) => <div key={index}>
            <ui.Image src={source} alt={copy.aiResponsePayload} />
            <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={14} />} onClick={() => setAttachments(current => current.filter((_, item) => item !== index))} />
          </div>)}</div>}
          messages={<StaticQuestionAiTurns locale={locale} jobs={visibleConversationJobs}
            manifestPath={manifestPath} supportedLanguages={supportedLanguages} current={draft ?? record}
            busy={answering || stoppingJob || saving || Boolean(activeConversationJob)} onApplyRejected={applyRejected} onRetry={retryJob} />}
        />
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
