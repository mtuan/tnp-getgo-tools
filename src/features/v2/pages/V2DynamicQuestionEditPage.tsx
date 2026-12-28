import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, RefreshCcw, RotateCcw, Save, X } from "lucide-react";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
} from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { AdvancedQuestionEditor } from "../../quiz-editor/components/AdvancedQuestionEditor";
import { questionService } from "../../quiz-editor/components/question-service";
import { withQuestionStatus } from "../../quiz-editor/domain/question-status";
import {
  saveContentV2ManagerQuestion,
  toManagerQuestion,
} from "../../topics/pages/ContentV2QuizManager";
import { v2DynamicQuestionEditRoute } from "../domain/v2-dynamic-question-route";
import { loadV2QuestionEdit, type LoadedV2QuestionEdit } from "./load-v2-question-edit";
import { loadDynamicReviewDraft } from "./dynamic-review-draft";
import { dynamicResetParts, resetDynamicReviewDraftParts, type DynamicResetPart } from "./dynamic-partial-reset";
import { mergeStaticQuestionFields, resetChangedQuestionReviewStages } from "../../quiz-editor/domain/static-question-fields";
import { QuestionSyncButton } from "../../topics/pages/quiz-manager/QuestionSyncButton";
import { QuizReviewToggle } from "../../topics/pages/quiz-manager/QuizReviewToggle";

type Props = {
  locale: AppSettings["locale"];
  route: string;
  onNavigate?(route: string): void;
  onBackActionChange?(action: (() => void) | null): void;
  embedded?: boolean;
  onBusyChange?(busy: boolean): void;
  onQuestionSaved?(record: ContestQuizQuestionRecord): void;
  onDirtyChange?(dirty: boolean): void;
  onReviewAdvance?(): void;
  /** Shown above the dynamic preview, such as the chip of the shared context the question uses. */
  previewBadge?: import("react").ReactNode;
  /** Changing this reloads the question in place, keeping the current view visible. */
  reloadToken?: number;
};

const noNavigation = () => {};

export function V2DynamicQuestionEditPage({
  locale,
  route,
  onNavigate = noNavigation,
  onBackActionChange,
  embedded = false,
  onBusyChange,
  onQuestionSaved,
  onDirtyChange,
  onReviewAdvance,
  previewBadge,
  reloadToken,
}: Props) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const contentCopy = (locale === "vi" ? vi : en).contentV2;
  const toast = ui.useToast();
  const routeInfo = useMemo(() => v2DynamicQuestionEditRoute(route), [route]);
  const contentBase = routeInfo?.dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const [loadedRoute, setLoadedRoute] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedV2QuestionEdit | null>(null);
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [originalPreviewRevision, setOriginalPreviewRevision] = useState(0);
  const [aiDraftJobId, setAiDraftJobId] = useState<string | null>(null);
  const [beforeAiDraft, setBeforeAiDraft] = useState<ContestQuizQuestionRecord | null>(null);

  useEffect(() => {
    onBusyChange?.(saving || loadingQuestion);
    return () => onBusyChange?.(false);
  }, [onBusyChange, saving, loadingQuestion]);

  const reviewRoute = routeInfo
    ? `${contentBase}/${encodeURIComponent(routeInfo.topicId)}/quizzes/${encodeURIComponent(routeInfo.quizId)}${loaded
      ? `/${encodeURIComponent(loaded.stored.id)}`
      : "?tab=questions"}`
    : contentBase;
  useEffect(() => {
    if (!onBackActionChange) return;
    const back = () => onNavigate(reviewRoute);
    onBackActionChange(back);
    return () => onBackActionChange(null);
  }, [onBackActionChange, onNavigate, reviewRoute]);
  useEffect(() => {
    if (!routeInfo) return;
    let active = true;
    setLoadingQuestion(true);
    setError(null);
    void loadV2QuestionEdit({
      routeInfo,
      locale,
      stage: "dynamic",
      includeNavigation: !embedded,
      loadFailed: copy.dynamicPageLoadFailed,
      questionLabel: copy.questionLabel,
    }).then(async (result) => {
      if (!active) return;
      const nextDraft = await loadDynamicReviewDraft(result.record, result.quiz.sharedCode);
      if (!active) return;
      setAiDraftJobId(null);
      setBeforeAiDraft(null);
      setLoaded(result);
      setLoadedRoute(route);
      setDraft(structuredClone(nextDraft));
    }).catch(() => {
      if (active) setError(copy.dynamicPageLoadFailed);
    }).finally(() => {
      if (active) setLoadingQuestion(false);
    });
    return () => { active = false; };
  }, [copy.dynamicPageLoadFailed, copy.questionLabel, embedded, locale, onNavigate, reloadToken, route, routeInfo]);

  const persistedRecord = loaded
    ? toManagerQuestion(loaded.stored) as ContestQuizQuestionRecord
    : null;
  const initialDraft = persistedRecord
    ? persistedRecord.advancedDynamic
      ? persistedRecord
      : questionService.createDynamicDraft(persistedRecord)
    : null;
  const dirty = Boolean(draft && initialDraft
    && JSON.stringify(draft) !== JSON.stringify(initialDraft));
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const switchingQuestion = loadedRoute !== route;
  const persist = useCallback(async (dynamicReviewed: boolean, requireDirty: boolean,
    source: ContestQuizQuestionRecord | null = draft) => {
    if (!routeInfo || !loaded || !source || switchingQuestion || requireDirty && !dirty || saving) return false;
    setSaving(true);
    setError(null);
    try {
      const reviewStages = {
        static: Boolean(source.reviewStages?.static),
        dynamic: dynamicReviewed,
      };
      const candidate = withQuestionStatus({
        ...source,
        reviewStages,
      }, reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
      const stored = await saveContentV2ManagerQuestion(
        routeInfo.topicId,
        routeInfo.quizId,
        loaded.stored,
        candidate,
        routeInfo.dataset,
      );
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      onQuestionSaved?.(saved);
      if (aiDraftJobId)
        await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "saved");
      setAiDraftJobId(null);
      setBeforeAiDraft(null);
      setLoaded((current) => current ? {
        ...current,
        stored,
        navigationItems: current.navigationItems.map((item) =>
          item.value === stored.id
            ? { ...item, reviewed: Boolean(saved.reviewStages?.dynamic) }
            : item,
        ),
      } : current);
      setDraft(structuredClone(saved));
      if (requireDirty)
        setOriginalPreviewRevision((current) => current + 1);
      toast.show({
        title: dynamicReviewed ? copy.reviewUpdated : copy.dynamicSaved,
        description: dynamicReviewed
          ? copy.dynamicVerifiedDescription.replace("{number}", String(saved.question_no))
          : copy.dynamicSavedDescription.replace("{number}", String(saved.question_no)),
        variant: "success",
      });
      return true;
    } catch {
      setError(copy.dynamicSaveFailed);
      toast.show({ title: copy.dynamicSaveFailed, variant: "error" });
      return false;
    } finally {
      setSaving(false);
    }
  }, [aiDraftJobId, copy, dirty, draft, loaded, locale, onQuestionSaved, routeInfo, saving, switchingQuestion, toast]);
  // Verify flips at once and saves in the background. Saves of one question queue behind each other, each one
  // building on the file the previous one wrote; a failed save puts the review mark back and says so.
  const routeRef = useRef(route);
  routeRef.current = route;
  const reviewSaves = useRef(new Map<string, { queue: Promise<void>; stored: LoadedV2QuestionEdit["stored"] }>());
  const toggleDynamicReview = useCallback((dynamicReviewed: boolean): boolean => {
    if (!routeInfo || !loaded || !draft || switchingQuestion || saving) return false;
    const { topicId, quizId, dataset } = routeInfo;
    const questionId = loaded.stored.id;
    const questionRoute = route;
    const jobId = aiDraftJobId;
    const withStages = (record: ContestQuizQuestionRecord, dynamic: boolean) => {
      const reviewStages = { static: Boolean(record.reviewStages?.static), dynamic };
      return withQuestionStatus({ ...record, reviewStages },
        reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
    };
    const withStoredStages = (stored: LoadedV2QuestionEdit["stored"], dynamic: boolean) => {
      if (stored.type !== "competition-question") return stored;
      const reviewStages = { static: Boolean(stored.reviewStages?.static), dynamic };
      return { ...stored, reviewStages, status: reviewStages.static && dynamic ? "reviewed" as const : "pending" as const };
    };
    const markNavigation = (reviewed: boolean, stored?: LoadedV2QuestionEdit["stored"]) =>
      setLoaded((current) => current?.stored.id === questionId ? {
        ...current,
        stored: stored ?? withStoredStages(current.stored, reviewed),
        navigationItems: current.navigationItems.map((item) =>
          item.value === questionId ? { ...item, reviewed } : item),
      } : current);
    const candidate = withStages(draft, dynamicReviewed);
    setError(null);
    setDraft(candidate);
    markNavigation(dynamicReviewed);
    onQuestionSaved?.(candidate);
    if (jobId) {
      setAiDraftJobId(null);
      setBeforeAiDraft(null);
    }
    const entry = reviewSaves.current.get(questionId) ?? { queue: Promise.resolve(), stored: loaded.stored };
    const run = entry.queue.then(async () => {
      try {
        const stored = await saveContentV2ManagerQuestion(topicId, quizId, entry.stored, candidate, dataset);
        entry.stored = stored;
        const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
        onQuestionSaved?.(saved);
        if (jobId)
          await window.getgo.resolveDynamicQuestionAiJobDraft(jobId, "saved").catch(() => undefined);
        if (routeRef.current === questionRoute) {
          setLoaded((current) => current?.stored.id === questionId ? { ...current, stored } : current);
          setDraft((current) => current === candidate ? structuredClone(saved) : current);
        }
      } catch (cause) {
        const restored = toManagerQuestion(entry.stored) as ContestQuizQuestionRecord;
        onQuestionSaved?.(restored);
        if (routeRef.current === questionRoute) {
          setDraft((current) => current === candidate ? withStages(candidate, !dynamicReviewed) : current);
          markNavigation(!dynamicReviewed, entry.stored);
          if (jobId) setAiDraftJobId(jobId);
          setError(copy.dynamicSaveFailed);
        }
        toast.show({
          title: copy.dynamicSaveFailed,
          description: `${copy.questionLabel.replace("{number}", String(candidate.question_no))}: ${cause instanceof Error ? cause.message : String(cause)}`,
          variant: "error",
        });
      }
    });
    entry.queue = run;
    reviewSaves.current.set(questionId, entry);
    void run.finally(() => {
      if (reviewSaves.current.get(questionId)?.queue === run) reviewSaves.current.delete(questionId);
    });
    return true;
  }, [aiDraftJobId, copy, draft, loaded, onQuestionSaved, route, routeInfo, saving, switchingQuestion, toast]);
  const save = useCallback(
    () => persist(false, true),
    [persist],
  );
  ui.useSaveShortcut({ enabled: dirty && !saving && !switchingQuestion, onSave: () => void save() });

  const saveStatic = async (edited: ContestQuizQuestionRecord, reviewed = false) => {
    if (!routeInfo || !loaded || !persistedRecord || !draft || saving) return;
    setSaving(true);
    setError(null);
    try {
      const candidate = withQuestionStatus({
        ...mergeStaticQuestionFields(persistedRecord, edited),
        reviewStages: {
          static: reviewed,
          dynamic: Boolean(persistedRecord.reviewStages?.dynamic),
        },
      }, reviewed && persistedRecord.reviewStages?.dynamic ? "verified" : "pending");
      const stored = await saveContentV2ManagerQuestion(
        routeInfo.topicId, routeInfo.quizId, loaded.stored, candidate, routeInfo.dataset,
      );
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      setLoaded(current => current ? { ...current, stored } : current);
      setDraft(current => current ? withQuestionStatus({
        ...mergeStaticQuestionFields(current, saved),
        reviewStages: {
          static: reviewed,
          dynamic: Boolean(current.reviewStages?.dynamic),
        },
      }, reviewed && current.reviewStages?.dynamic ? "verified" : "pending") : current);
      onQuestionSaved?.(saved);
      setOriginalPreviewRevision(current => current + 1);
      toast.show({ title: copy.staticSaved,
        description: copy.staticSavedDescription.replace("{number}", String(saved.question_no)), variant: "success" });
    } catch (cause) {
      setError(copy.staticSaveFailed);
      toast.show({ title: copy.staticSaveFailed,
        description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
      throw cause;
    } finally {
      setSaving(false);
    }
  };

  /** Shows the Static question as it is saved now, after a job changed it; unsaved Dynamic edits stay. */
  const reloadStatic = async () => {
    if (!routeInfo || !loaded) return;
    const stored = await window.getgo.loadContentV2Question(routeInfo.topicId, routeInfo.quizId, loaded.stored.id, routeInfo.dataset);
    const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
    setLoaded(current => current?.stored.id === stored.id ? { ...current, stored } : current);
    setDraft(current => current && routeRef.current === route ? withQuestionStatus({
      ...mergeStaticQuestionFields(current, saved),
      reviewStages: { static: Boolean(saved.reviewStages?.static), dynamic: Boolean(current.reviewStages?.dynamic) },
    }, "pending") : current);
    onQuestionSaved?.(saved);
    setOriginalPreviewRevision(current => current + 1);
  };

  if (!routeInfo || error && (!loaded || !embedded && switchingQuestion))
    return <ui.ErrorFrame message={error ?? copy.dynamicPageLoadFailed} />;
  // While the question loads, a full page keeps its header layout with skeletons for the actions and question list.
  if ((!loaded || !draft || switchingQuestion) && !embedded)
    return <section className="question-detail-page v2-dynamic-question-edit-page" aria-busy="true">
      <ui.PageHeader className="quiz-compare-page-header" eyebrow={contentCopy.questionDetail} title={copy.dynamicEditPageTitle}
        actions={<ui.Skeleton shape="control" width="7em" label={copy.dynamicPageLoading} />}
        navigation={<ui.Skeleton shape="control" width="min(32em, 100%)" />} />
    </section>;
  if (!loaded || !draft)
    return <ui.PageLoading label={copy.dynamicPageLoading} />;

  const discard = async () => {
    try {
      const discarded = aiDraftJobId
        ? await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "discarded") : null;
      const previousId = discarded?.input.context.previousDynamicDraftJobId;
      const previousJob = typeof previousId === "string"
        ? await window.getgo.getDynamicQuestionAiJob(previousId) : null;
      setAiDraftJobId(previousJob?.draftStatus === "pending" ? previousJob.id : null);
      setDraft(structuredClone(beforeAiDraft ?? initialDraft!));
      setBeforeAiDraft(previousJob?.draftStatus === "pending" ? previousJob.input.question as ContestQuizQuestionRecord : null);
      setOriginalPreviewRevision(current => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.dynamicSaveFailed);
    }
  };
  const dynamicReviewed = Boolean(draft.reviewStages?.dynamic);
  const resetDynamicCode = async (parts: DynamicResetPart[] = dynamicResetParts) => {
    if (saving || loadingQuestion) return false;
    // Reset is saved at once, so leaving the question keeps it instead of reloading the old code from disk.
    const reset = await resetDynamicReviewDraftParts(draft, parts);
    setDraft(reset);
    setOriginalPreviewRevision((current) => current + 1);
    await persist(Boolean(reset.reviewStages?.dynamic), false, reset);
    return true;
  };
  const navigateQuestion = (questionId: string) => {
    if (!routeInfo || questionId === loaded.stored.id) return;
    if (dirty && !window.confirm(copy.dynamicNavigateUnsaved)) return;
    setLoadingQuestion(true);
    onNavigate(
      `${contentBase}/${encodeURIComponent(routeInfo.topicId)}`
      + `/quizzes/${encodeURIComponent(routeInfo.quizId)}`
      + `/${encodeURIComponent(questionId)}/dynamic`,
    );
  };
  const resetAction = <DynamicResetAction
    key={loaded.stored.id}
    embedded={embedded}
    copy={copy}
    disabled={saving || loadingQuestion}
    onReset={resetDynamicCode}
    onError={setError}
  />;
  const verifyAction = <ui.Button
    variant={embedded ? "icon" : "outline"}
    color={dynamicReviewed ? "success" : "neutral"}
    icon={<Check size={16} />}
    loading={saving}
    disabled={saving}
    title={dynamicReviewed ? copy.unverifyDynamicQuestion : copy.verifyDynamicQuestion}
    aria-label={dynamicReviewed ? copy.unverifyDynamicQuestion : copy.verifyDynamicQuestion}
    aria-pressed={dynamicReviewed}
    onClick={() => void toggleDynamicReview(!dynamicReviewed)}
  >{embedded ? undefined : dynamicReviewed ? copy.verifiedAction : copy.verifyAction}</ui.Button>;
  // Saves the mark alone: unsaved edits in the draft stay unsaved, and the review stays as it is.
  const toggleSyncIgnored = async (ignored: boolean) => {
    setSaving(true);
    try {
      const pendingReview = reviewSaves.current.get(loaded.stored.id);
      await pendingReview?.queue;
      const before = pendingReview?.stored ?? loaded.stored;
      const stored = await saveContentV2ManagerQuestion(routeInfo.topicId, routeInfo.quizId, before,
        { ...toManagerQuestion(before) as ContestQuizQuestionRecord, syncIgnored: ignored || undefined }, routeInfo.dataset);
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      setLoaded(current => current?.stored.id === stored.id ? { ...current, stored } : current);
      if (dirty) setDraft(current => current ? { ...current, syncIgnored: ignored || undefined } : current);
      else setDraft(structuredClone(saved.advancedDynamic ? saved : questionService.createDynamicDraft(saved)));
      onQuestionSaved?.(saved);
    } finally {
      setSaving(false);
    }
  };
  const syncAction = embedded && routeInfo.dataset === "v3" ? <QuestionSyncButton locale={locale}
    ignored={draft.syncIgnored === true} disabled={saving || loadingQuestion} onToggle={toggleSyncIgnored} /> : undefined;
  const questionNavigation = <ui.QuestionNavigator
    keyboardNavigation={!embedded}
    value={loaded.stored.id}
    items={loaded.navigationItems ?? []}
    disabled={saving || loadingQuestion}
    onValueChange={navigateQuestion}
  />;

  return <section className="question-detail-page v2-dynamic-question-edit-page"
    aria-busy={loadingQuestion} inert={embedded && switchingQuestion && !error}>
    {!embedded && <ui.PageHeader
      className="quiz-compare-page-header"
      eyebrow={contentCopy.questionDetail}
      crumbLabels={loaded.crumbLabels}
      title={copy.dynamicEditPageTitle}
      actions={verifyAction}
      navigation={questionNavigation}
    />}
    {error && <ui.ErrorFrame message={error} />}
    <AdvancedQuestionEditor
      key={embedded ? loaded.manifestPath : `${loaded.manifestPath}:${loaded.stored.id}`}
      aiRoute={loadedRoute ?? route}
      layout="comparison"
      originalPreviewRevision={originalPreviewRevision}
      codeRevision={originalPreviewRevision}
      aiPromptless
      aiConversationDefaultOpen={embedded}
      aiConversationExclusive={embedded}
      aiReviewActions={{
        reset: () => resetDynamicCode(),
        verify: async () => toggleDynamicReview(true),
      }}
      aiLeadingActions={embedded ? undefined : resetAction}
      previewBadge={previewBadge}
      dynamicMenuActions={embedded ? <>{syncAction}{resetAction}</> : undefined}
      dynamicHeaderActions={embedded ? <QuizReviewToggle
        reviewed={dynamicReviewed} ignoredLabel={draft.syncIgnored ? copy.syncIgnored : undefined} pending={saving} disabled={saving || loadingQuestion}
        reviewedLabel={copy.markDynamicReviewed} pendingLabel={copy.markDynamicPending}
        onToggle={(advance) => {
          if (toggleDynamicReview(!dynamicReviewed) && !dynamicReviewed && advance) onReviewAdvance?.();
        }}
      /> : undefined}
      staticSyncAction={syncAction}
      aiTrailingActions={<>
        {(embedded || !aiDraftJobId) && <ui.Button
          variant={embedded ? "icon" : "outline"}
          color="neutral"
          icon={embedded ? <X size={16} /> : <RotateCcw />}
          disabled={!dirty || saving}
          title={copy.discardDynamicEdit}
          aria-label={copy.discardDynamicEdit}
          onClick={() => void discard()}
        >{embedded ? undefined : copy.discardAction}</ui.Button>}
        <ui.Button
          variant={embedded ? "icon" : "solid"}
          color="primary"
          icon={<Save size={16} />}
          loading={saving}
          disabled={!dirty || saving}
          title={copy.saveDynamicEdit}
          aria-label={copy.saveDynamicEdit}
          onClick={() => void save()}
        >{embedded ? undefined : copy.saveAction}</ui.Button>
      </>}
      record={draft}
      path={`${loaded.manifestPath}/questions/${loaded.stored.id}`}
      manifestPath={loaded.manifestPath}
      context={{
        previousDynamicDraftJobId: aiDraftJobId,
        topicId: routeInfo.topicId,
        quizId: routeInfo.quizId,
        title: loaded.quiz.title,
        topicGrades: loaded.learnerContext.topicGrades,
        ...(loaded.learnerContext.recommendedAgeRange
          ? { recommendedAgeRange: loaded.learnerContext.recommendedAgeRange }
          : {}),
        ...(loaded.quiz.type === "competition-paper"
          ? {
              year: loaded.quiz.year,
              grade: loaded.quiz.grade,
              round: loaded.quiz.round,
            }
          : {}),
      }}
      locale={locale}
      quizSharedCode={loaded.quiz.sharedCode}
      supportedLanguages={loaded.quiz.type === "competition-paper"
        ? loaded.quiz.supportedLanguages
        : ["en", "vi"]}
      onChange={(next) => setDraft(current => {
        if (!current) return next;
        const changed = resetChangedQuestionReviewStages(current, next);
        return withQuestionStatus(changed,
          changed.reviewStages?.static && changed.reviewStages.dynamic ? "verified" : "pending");
      })}
      onDiscardAiDraft={aiDraftJobId && !saving ? discard : undefined}
      onAiDraftJobChange={(id, previous) => {
        setAiDraftJobId(id);
        setBeforeAiDraft(previous);
      }}
      onSave={() => void save()}
      onSaveStatic={saveStatic}
      onReloadStatic={reloadStatic}
      onResetStatic={async () => {
        const generated = await questionService.generateDynamic(draft, true, loaded.quiz.sharedCode);
        const next = structuredClone(draft);
        const target = next as unknown as Record<string, unknown>;
        const source = generated.question as unknown as Record<string, unknown>;
        for (const field of ["category", "text_en", "text_vn", "image_datas", "answer", "explanation"]) {
          if (source[field] === undefined) delete target[field];
          else target[field] = structuredClone(source[field]);
        }
        await saveStatic(next);
      }}
      onSavePanelNote={async (stage, note) => {
        const aiInstruction = { ...persistedRecord!.aiInstruction,
          panelNotes: { ...persistedRecord!.aiInstruction?.panelNotes, [stage]: note },
          updatedAt: new Date().toISOString() };
        const stored = await saveContentV2ManagerQuestion(routeInfo.topicId, routeInfo.quizId,
          loaded.stored, { ...persistedRecord!, aiInstruction }, routeInfo.dataset);
        setLoaded(current => current ? { ...current, stored } : current);
        setDraft(current => current ? { ...current, aiInstruction } : current);
        onQuestionSaved?.(toManagerQuestion(stored) as ContestQuizQuestionRecord);
      }}
      staticReviewPending={saving}
      onToggleStaticReviewed={() => {
        void saveStatic(draft, !draft.reviewStages?.static);
      }}
    />
  </section>;
}

const allResetParts = (): Record<DynamicResetPart, boolean> => ({ question: true, answer: true, explanation: true });

/**
 * Reset button and its parts dialog. It owns the dialog state so opening it re-renders only this button and
 * the dialog, not the whole dynamic editor (AI conversation and previews) behind it.
 */
function DynamicResetAction({ embedded, copy, disabled, onReset, onError }: {
  embedded: boolean;
  copy: typeof en.quizCompare;
  disabled: boolean;
  onReset(parts: DynamicResetPart[]): Promise<boolean>;
  onError(message: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [parts, setParts] = useState(allResetParts);
  const labels: Record<DynamicResetPart, string> = {
    question: copy.resetPartQuestion, answer: copy.resetPartAnswer, explanation: copy.resetPartExplanation,
  };
  const openDialog = () => {
    setParts(allResetParts());
    setOpen(true);
  };
  return <>
    {embedded ? <ui.ActionMenuAction color="danger" icon={<RefreshCcw size={16} />} disabled={disabled}
      title={copy.resetDynamicCodeDescription} label={copy.resetCodeAction} onSelect={openDialog} />
      : <ui.Button variant="outline" color="danger" icon={<RefreshCcw size={16} />} disabled={disabled}
        title={copy.resetDynamicCodeDescription} aria-label={copy.resetCodeAction} onClick={openDialog}
      >{copy.resetCodeAction}</ui.Button>}
    {open && <ui.DialogFrame
      presentation="modal"
      className="dynamic-reset-dialog"
      title={copy.resetCodeAction}
      busy={resetting}
      error={null}
      cancelLabel={copy.cancelEdit}
      submitLabel={copy.resetCodeAction}
      submitColor="danger"
      submitIcon={<RefreshCcw />}
      submitDisabled={!dynamicResetParts.some(part => parts[part])}
      onClose={() => setOpen(false)}
      onSubmit={async event => {
        event.preventDefault();
        if (resetting) return;
        setResetting(true);
        try {
          if (await onReset(dynamicResetParts.filter(part => parts[part]))) setOpen(false);
        } catch (cause) {
          setOpen(false);
          onError(cause instanceof Error ? cause.message : String(cause));
        } finally {
          setResetting(false);
        }
      }}
    >
      <p>{copy.resetDynamicCodePartsDescription}</p>
      <ui.Form autoFocus={false} values={parts}
        onChange={(name, value) => setParts(current => ({ ...current, [name]: value === true }))}
        fields={[{ boxed: true, fields: dynamicResetParts.map(part => ({
          name: part, type: "toggle", presentation: "row", label: labels[part], disabled: resetting,
        })) }]} />
    </ui.DialogFrame>}
  </>;
}
