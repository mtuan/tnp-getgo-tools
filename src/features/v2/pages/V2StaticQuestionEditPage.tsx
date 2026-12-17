import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, Save } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord, DynamicQuestionAiJob, DynamicQuestionAiJobInput, StaticQuestionAnswerResult } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { DynamicQuestionAiProcessing, QuestionAiResultDialog } from "../../quiz-editor/components/QuestionAiControls";
import { PromptlessDynamicAiAction } from "../../quiz-editor/components/PromptlessDynamicAiAction";
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer";
import { StaticQuestionComparisonEditor } from "../../quiz-editor/components/StaticQuestionComparisonEditor";
import { questionService, type GeneratedQuestion } from "../../quiz-editor/components/question-service";
import { withQuestionStatus } from "../../quiz-editor/domain/question-status";
import { saveContentV2ManagerQuestion, toManagerQuestion } from "../../topics/pages/ContentV2QuizManager";
import { v2StaticQuestionEditRoute } from "../domain/v2-static-question-route";
import { loadV2QuestionEdit, type LoadedV2QuestionEdit } from "./load-v2-question-edit";

type Props = {
  locale: AppSettings["locale"];
  route: string;
  onNavigate(route: string): void;
  onBackActionChange(action: (() => void) | null): void;
};

export function V2StaticQuestionEditPage({ locale, route, onNavigate, onBackActionChange }: Props) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const contentCopy = (locale === "vi" ? vi : en).contentV2;
  const toast = ui.useToast();
  const pathname = new URL(route, "app://getgo").pathname;
  const routeInfo = useMemo(() => v2StaticQuestionEditRoute(pathname), [pathname]);
  const contentBase = routeInfo?.dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const [loaded, setLoaded] = useState<LoadedV2QuestionEdit | null>(null);
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [dynamicPreview, setDynamicPreview] = useState<GeneratedQuestion | null>(null);
  const [dynamicError, setDynamicError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiJob, setAiJob] = useState<{ route: string; id: string } | null>(null);
  const [lastAiResult, setLastAiResult] = useState<DynamicQuestionAiJob | null>(null);
  const [lastResultOpen, setLastResultOpen] = useState(false);
  const [activeJob, setActiveJob] = useState<DynamicQuestionAiJob | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [aiDraftJobId, setAiDraftJobId] = useState<string | null>(null);
  const activeAiRoute = useRef("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [error, setError] = useState<string | null>(null);

  const reviewRoute = routeInfo
    ? `${contentBase}/${encodeURIComponent(routeInfo.topicId)}/quizzes/${encodeURIComponent(routeInfo.quizId)}${loaded
      ? `/${encodeURIComponent(loaded.stored.id)}`
      : "?tab=questions"}`
    : contentBase;
  useEffect(() => {
    const back = () => onNavigate(reviewRoute);
    onBackActionChange(back);
    return () => onBackActionChange(null);
  }, [onBackActionChange, onNavigate, reviewRoute]);

  useEffect(() => {
    if (!routeInfo) return;
    let active = true;
    setLoadingQuestion(true);
    setError(null);
    setDynamicPreview(null);
    setDynamicError(null);
    void loadV2QuestionEdit({
      routeInfo,
      locale,
      stage: "static",
      loadFailed: copy.staticPageLoadFailed,
      questionLabel: copy.questionLabel,
    }).then(async (result) => {
      if (!active) return;
      setLoaded(result);
      setDraft(structuredClone(result.record));
      if (!result.record.advancedDynamic) {
        setDynamicError(copy.questionFailed);
        return;
      }
      try {
        const generated = await questionService.generateDynamic(
          result.record,
          true,
          result.quiz.sharedCode,
        );
        if (active) setDynamicPreview(generated);
      } catch {
        if (active) setDynamicError(copy.questionFailed);
      }
    }).catch(() => {
      if (active) setError(copy.staticPageLoadFailed);
    }).finally(() => {
      if (active) setLoadingQuestion(false);
    });
    return () => { active = false; };
  }, [copy.questionFailed, copy.questionLabel, copy.staticPageLoadFailed, locale, onNavigate, routeInfo]);

  const aiRoute = loaded && routeInfo &&
    (loaded.stored.id === routeInfo.question || String(loaded.questionNumber) === routeInfo.question)
    ? `${reviewRoute}/static` : "";
  activeAiRoute.current = aiRoute;
  const requestedJobId = useMemo(() => new URL(route, "app://getgo").searchParams.get("aiJob"), [route]);
  useEffect(() => {
    setInstructions("");
    setAiDraftJobId(null);
    setAiBusy(false);
    setLastAiResult(null);
    setLastResultOpen(false);
    setActiveJob(null);
  }, [aiRoute]);

  useEffect(() => {
    if (!aiRoute) return;
    let active = true;
    let timer: number | undefined;
    const refresh = async (id?: string) => {
      timer = undefined;
      try {
        const jobs = id ? [] : (await window.getgo.getDynamicQuestionAiJobs()).jobs.filter(item =>
          item.input.route === aiRoute && item.operation === "revise-static");
        const job = id ? await window.getgo.getDynamicQuestionAiJob(id)
          : jobs.find(item => ["queued", "running", "paused"].includes(item.status))
            ?? jobs.find(item => item.draftStatus === "pending") ?? jobs[0];
        if (!active) return;
        if (!job || job.input.route !== aiRoute || job.operation !== "revise-static") {
          if (id) throw new Error(copy.aiResultLoadFailed);
          return;
        }
        if (["queued", "running", "paused"].includes(job.status)) {
          setAiBusy(true);
          setActiveJob(job);
          setRegenerating(Boolean(job.input.regenerateStatic));
          timer = window.setTimeout(() => void refresh(job.id), 750);
          return;
        }
        setLastAiResult(jobs[0] ?? job);
        if (job.status === "failed") {
          if (id) throw new Error(job.error ?? copy.aiAttemptFailed);
          return;
        }
        if (job.status !== "completed" || !job.result) return;
        if (job.draftStatus !== "pending" || !draftRef.current) return;
        const result = job.result as StaticQuestionAnswerResult;
        const submitted = job.input.question as ContestQuizQuestionRecord;
        const next = applyAiAnswer({
          ...draftRef.current, answer: submitted.answer, image_datas: submitted.image_datas,
          explanation: submitted.explanation,
        }, result);
        setDraft(withQuestionStatus({
          ...next,
          reviewStages: { static: false, dynamic: Boolean(next.reviewStages?.dynamic) },
        }, "pending"));
        setAiDraftJobId(job.id);
        toast.show({ title: copy.aiProposalLoaded, description: copy.aiDraftResultDescription });
      } catch (cause) {
        if (active) toast.show({ title: copy.aiResultLoadFailed, variant: "error",
          description: cause instanceof Error ? cause.message : String(cause) });
      } finally {
        if (active && timer === undefined) {
          setAiBusy(false);
          setActiveJob(null);
        }
      }
    };
    // Poll only while a request is active or when opening its result.
    void refresh(aiJob?.route === aiRoute ? aiJob.id : requestedJobId ?? undefined);
    return () => { active = false; window.clearTimeout(timer); };
  }, [aiJob, aiRoute, requestedJobId, copy, toast]);

  useEffect(() => {
    if (!aiBusy) {
      setElapsed(0);
      return;
    }
    const startedAt = activeJob ? Date.parse(activeJob.startedAt ?? activeJob.createdAt) : Date.now();
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [aiBusy, activeJob?.startedAt, activeJob?.createdAt]);

  const requestAi = async (regenerateStatic: boolean, retry?: DynamicQuestionAiJobInput) => {
    if (!aiRoute || !routeInfo || !loaded || !draft || saving || aiBusy) return;
    setAiBusy(true);
    setRegenerating(regenerateStatic);
    try {
      const job = await window.getgo.startDynamicQuestionAiJob(retry ?? {
        operation: "revise-static", regenerateStatic, question: draft, instructions: instructions.trim(),
        route: aiRoute, manifestPath: loaded.manifestPath,
        context: { topicId: routeInfo.topicId, quizId: routeInfo.quizId, title: loaded.quiz.title },
      });
      if (activeAiRoute.current === aiRoute) setAiJob({ route: aiRoute, id: job.id });
    } catch (cause) {
      if (activeAiRoute.current !== aiRoute) return;
      setAiBusy(false);
      toast.show({ title: copy.aiResultLoadFailed, variant: "error",
        description: cause instanceof Error ? cause.message : String(cause) });
    }
  };

  const persistedRecord = loaded
    ? toManagerQuestion(loaded.stored) as ContestQuizQuestionRecord
    : null;
  const dirty = Boolean(draft && persistedRecord
    && JSON.stringify(draft) !== JSON.stringify(persistedRecord));

  const persist = useCallback(async (staticReviewed: boolean, requireDirty: boolean) => {
    if (!routeInfo || !loaded || !draft || requireDirty && !dirty || saving || aiBusy) return;
    setSaving(true);
    setError(null);
    try {
      const reviewStages = {
        static: staticReviewed,
        dynamic: Boolean(draft.reviewStages?.dynamic),
      };
      const candidate = withQuestionStatus({ ...draft, reviewStages },
        reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
      const stored = await saveContentV2ManagerQuestion(
        routeInfo.topicId,
        routeInfo.quizId,
        loaded.stored,
        candidate,
        routeInfo.dataset,
      );
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      setLoaded((current) => current ? {
        ...current,
        stored,
        record: saved,
        navigationItems: current.navigationItems.map((item) => item.value === stored.id
          ? { ...item, reviewed: Boolean(saved.reviewStages?.static) }
          : item),
      } : current);
      setDraft(structuredClone(saved));
      if (aiDraftJobId) {
        await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "saved");
        setAiDraftJobId(null);
      }
      toast.show({
        title: staticReviewed ? copy.reviewUpdated : copy.staticSaved,
        description: staticReviewed
          ? copy.staticVerifiedDescription.replace("{number}", String(saved.question_no))
          : copy.staticSavedDescription.replace("{number}", String(saved.question_no)),
        variant: "success",
      });
    } catch {
      setError(copy.staticSaveFailed);
      toast.show({ title: copy.staticSaveFailed, variant: "error" });
    } finally {
      setSaving(false);
    }
  }, [aiBusy, aiDraftJobId, copy, dirty, draft, loaded, locale, routeInfo, saving, toast]);
  const save = useCallback(() => persist(false, true), [persist]);
  ui.useSaveShortcut({ enabled: dirty && !saving && !aiBusy, onSave: () => void save() });

  if (!routeInfo || error && !loaded)
    return <ui.ErrorFrame message={error ?? copy.staticPageLoadFailed} />;
  // While the question loads, the page keeps its header layout with skeletons for the actions and question list.
  if (!loaded || !draft)
    return <section className="question-detail-page v2-static-question-edit-page" aria-busy="true">
      <ui.PageHeader className="quiz-compare-page-header" eyebrow={contentCopy.questionDetail} title={copy.staticEditPageTitle}
        actions={<ui.Skeleton shape="control" width="7em" label={copy.staticPageLoading} />}
        navigation={<ui.Skeleton shape="control" width="min(32em, 100%)" />} />
    </section>;

  const cancelAi = () => {
    const jobId = activeJob?.id ?? (aiJob?.route === aiRoute ? aiJob.id : undefined);
    if (jobId) void window.getgo.cancelBackgroundJob(jobId).catch(cause => {
      toast.show({ title: copy.aiResultLoadFailed, variant: "error", description: String(cause) });
    });
  };
  const staticReviewed = Boolean(draft.reviewStages?.static);
  const navigateQuestion = (questionId: string) => {
    if (questionId === loaded.stored.id) return;
    if (dirty && !window.confirm(copy.staticNavigateUnsaved)) return;
    setLoadingQuestion(true);
    onNavigate(`${contentBase}/${encodeURIComponent(routeInfo.topicId)}`
      + `/quizzes/${encodeURIComponent(routeInfo.quizId)}`
      + `/${encodeURIComponent(questionId)}/static`);
  };

  return <section className="question-detail-page v2-static-question-edit-page">
    <ui.PageHeader
      className="quiz-compare-page-header"
      eyebrow={contentCopy.questionDetail}
      crumbLabels={loaded.crumbLabels}
      title={copy.staticEditPageTitle}
      actions={<ui.Button
          variant="outline"
          color="neutral"
          className={`dynamic-review-action${staticReviewed ? " is-reviewed" : ""}`}
          icon={<Check />}
          loading={saving}
          disabled={saving || aiBusy}
          title={staticReviewed ? copy.unverifyStaticQuestion : copy.verifyStaticQuestion}
          onClick={() => void persist(!staticReviewed, false)}
        >{staticReviewed ? copy.verifiedAction : copy.verifyAction}</ui.Button>}
      navigation={<ui.QuestionNavigator
        value={loaded.stored.id}
        items={loaded.navigationItems}
        disabled={saving || loadingQuestion}
        onValueChange={navigateQuestion}
      />}
    />
    {error && <ui.ErrorFrame message={error} />}
    <StaticQuestionComparisonEditor
      record={draft}
      dynamicPreview={dynamicPreview}
      dynamicError={dynamicError}
      manifestPath={loaded.manifestPath}
      supportedLanguages={loaded.quiz.type === "competition-paper"
        ? loaded.quiz.supportedLanguages
        : ["en", "vi"]}
      locale={locale}
      actions={<ui.Panel className={`ai-generator-panel ai-generator-compact${aiBusy ? " is-processing" : ""}`}>
        <div className="ai-generator-form">
          {aiBusy ? <DynamicQuestionAiProcessing
            label={regenerating ? copy.aiStaticRegenerating : copy.aiStaticFixing}
            elapsed={elapsed} cancelLabel={copy.aiCancel}
            onCancel={activeJob || aiJob?.route === aiRoute ? cancelAi : undefined} />
            : <div className="ai-generator-input-row">
              <span className="ai-generator-action-group">
                <PromptlessDynamicAiAction locale={locale} staticQuestion disabled={saving || loadingQuestion}
                  instructions={instructions} onInstructionsChange={setInstructions}
                  onFix={() => void requestAi(false)} onRegenerate={() => void requestAi(true)}
                  hasLastResult={Boolean(lastAiResult)} onLastResult={() => setLastResultOpen(true)} />
              </span>
              <span className="ai-generator-action-group is-trailing">
                <ui.Button
                  variant="outline"
                  color="neutral"
                  icon={<RotateCcw />}
                  disabled={(!dirty && !aiDraftJobId) || saving || aiBusy}
                  title={copy.discardStaticEdit}
                  onClick={() => {
                    void (async () => {
                      try {
                        if (aiDraftJobId) await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "discarded");
                        if (activeAiRoute.current !== aiRoute) return;
                        setAiDraftJobId(null);
                        setDraft(structuredClone(persistedRecord!));
                      } catch (cause) {
                        toast.show({ title: copy.aiResultLoadFailed, variant: "error",
                          description: cause instanceof Error ? cause.message : String(cause) });
                      }
                    })();
                  }}
                >{copy.discardAction}</ui.Button>
                <ui.Button
                  variant="solid"
                  color="primary"
                  icon={<Save />}
                  loading={saving}
                  disabled={!dirty || saving || aiBusy}
                  title={copy.saveStaticEdit}
                  onClick={() => void save()}
                >{copy.saveAction}</ui.Button>
              </span>
            </div>}
        </div>
      </ui.Panel>}
      editingDisabled={aiBusy}
      onChange={(next) => !aiBusy && setDraft(withQuestionStatus({
        ...next,
        reviewStages: {
          static: false,
          dynamic: Boolean(next.reviewStages?.dynamic),
        },
      }, "pending"))}
    />
    {lastResultOpen && lastAiResult && <QuestionAiResultDialog
      locale={locale}
      operation={lastAiResult.input.regenerateStatic ? copy.aiRequestRegenerate : copy.aiStaticFixAction}
      startedAt={lastAiResult.startedAt ?? lastAiResult.createdAt}
      durationMs={Math.max(0, Date.parse(lastAiResult.finishedAt ?? lastAiResult.createdAt)
        - Date.parse(lastAiResult.startedAt ?? lastAiResult.createdAt))}
      instructions={lastAiResult.input.instructions}
      summary={lastAiResult.status === "failed" ? copy.aiAttemptFailed
        : lastAiResult.status === "cancelled" ? (locale === "vi" ? vi : en).jobs.statuses.cancelled
        : lastAiResult.draftStatus === "pending" ? copy.aiDraftResultDescription : copy.aiProposalLoaded}
      error={lastAiResult.error}
      onClose={() => setLastResultOpen(false)}
      onRetry={lastAiResult.status === "failed" || lastAiResult.status === "cancelled" ? () => {
        setLastResultOpen(false);
        setInstructions(lastAiResult.input.instructions);
        void requestAi(Boolean(lastAiResult.input.regenerateStatic), lastAiResult.input);
      } : undefined}
    >
      {lastAiResult.status === "completed" && lastAiResult.result && <ui.QuestionPreview
        question={questionService.loadStatic(applyAiAnswer(
          lastAiResult.input.question as ContestQuizQuestionRecord,
          lastAiResult.result as StaticQuestionAnswerResult,
        )).question}
        manifestPath={loaded.manifestPath}
        supportedLanguages={loaded.quiz.type === "competition-paper" ? loaded.quiz.supportedLanguages : ["en", "vi"]}
        locale={locale}
        density="compact"
      />}
    </QuestionAiResultDialog>}
  </section>;
}
