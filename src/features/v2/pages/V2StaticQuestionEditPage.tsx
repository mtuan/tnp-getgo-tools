import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Save } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { confirmContentSafetyReview } from "../../content-safety/components/confirm-content-safety-review";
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
  const routeInfo = useMemo(() => v2StaticQuestionEditRoute(route), [route]);
  const contentBase = routeInfo?.dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const [loaded, setLoaded] = useState<LoadedV2QuestionEdit | null>(null);
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [dynamicPreview, setDynamicPreview] = useState<GeneratedQuestion | null>(null);
  const [dynamicError, setDynamicError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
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
      onNavigate,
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

  const persistedRecord = loaded
    ? toManagerQuestion(loaded.stored) as ContestQuizQuestionRecord
    : null;
  const dirty = Boolean(draft && persistedRecord
    && JSON.stringify(draft) !== JSON.stringify(persistedRecord));

  const persist = useCallback(async (staticReviewed: boolean, requireDirty: boolean) => {
    if (!routeInfo || !loaded || !draft || requireDirty && !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const reviewStages = {
        static: staticReviewed,
        dynamic: Boolean(draft.reviewStages?.dynamic),
      };
      const candidate = withQuestionStatus({ ...draft, reviewStages },
        reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
      if (reviewStages.static && reviewStages.dynamic
        && !(await confirmContentSafetyReview(window.getgo, candidate, locale))) return;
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
  }, [copy, dirty, draft, loaded, locale, routeInfo, saving, toast]);
  const save = useCallback(() => persist(false, true), [persist]);
  ui.useSaveShortcut({ enabled: dirty && !saving, onSave: () => void save() });

  if (!routeInfo || error && !loaded)
    return <ui.ErrorFrame message={error ?? copy.staticPageLoadFailed} />;
  if (!loaded || !draft)
    return <ui.PageLoading label={copy.staticPageLoading} />;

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
      breadcrumbs={loaded.breadcrumbs}
      title={copy.staticEditPageTitle}
      description={copy.staticEditPageDescription.replace("{number}", String(loaded.questionNumber))}
      actions={<ui.Button
          variant="outline"
          color="neutral"
          className={`dynamic-review-action${staticReviewed ? " is-reviewed" : ""}`}
          icon={<Check />}
          loading={saving}
          disabled={saving}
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
      actions={<>
        <ui.Button
          variant="outline"
          color="neutral"
          icon={<RotateCcw />}
          disabled={!dirty || saving}
          title={copy.discardStaticEdit}
          onClick={() => setDraft(structuredClone(persistedRecord!))}
        >{copy.discardAction}</ui.Button>
        <ui.Button
          variant="solid"
          color="primary"
          icon={<Save />}
          loading={saving}
          disabled={!dirty || saving}
          title={copy.saveStaticEdit}
          onClick={() => void save()}
        >{copy.saveAction}</ui.Button>
      </>}
      onChange={(next) => setDraft(withQuestionStatus({
        ...next,
        reviewStages: {
          static: false,
          dynamic: Boolean(next.reviewStages?.dynamic),
        },
      }, "pending"))}
    />
  </section>;
}
