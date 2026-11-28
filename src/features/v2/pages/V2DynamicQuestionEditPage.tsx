import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RefreshCcw, RotateCcw, Save } from "lucide-react";
import type {
  AppSettings,
  ContestQuizQuestionRecord,
} from "../../../shared/domain/models";
import type { ContentV2Question, ContentV2Quiz } from "../../topics/domain/content-v2";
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
import { confirmContentSafetyReview } from "../../content-safety/components/confirm-content-safety-review";
import { formatQuestionCode } from "../../quiz-editor/domain/question-dynamics";
import {
  addDynamicQuestionAssetReferences,
  replaceDynamicQuestionAssetReference,
} from "../../quiz-editor/domain/dynamic-question-assets";
import { PdfExtractedImagePickerDialog } from "../../topics/pages/quiz-manager/PdfExtractedImagePickerDialog";
import { localizedText } from "../../../shared/domain/localized-text";

type LoadedQuestion = {
  stored: ContentV2Question;
  quiz: ContentV2Quiz;
  manifestPath: string;
  questionNumber: number;
  breadcrumbs: ui.BreadcrumbItem[];
  navigationItems: Array<{
    value: string;
    label: string;
    description?: string;
    reviewed: boolean;
  }>;
};

type Props = {
  locale: AppSettings["locale"];
  route: string;
  onNavigate(route: string): void;
  onBackActionChange(action: (() => void) | null): void;
};

export function V2DynamicQuestionEditPage({
  locale,
  route,
  onNavigate,
  onBackActionChange,
}: Props) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const contentCopy = (locale === "vi" ? vi : en).contentV2;
  const toast = ui.useToast();
  const routeInfo = useMemo(() => v2DynamicQuestionEditRoute(route), [route]);
  const [loaded, setLoaded] = useState<LoadedQuestion | null>(null);
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [originalPreviewRevision, setOriginalPreviewRevision] = useState(0);
  const [previewImageReference, setPreviewImageReference] = useState<string | null>(null);
  const [addImagesOpen, setAddImagesOpen] = useState(false);

  const reviewRoute = routeInfo
    ? `/v2/topics/content/${encodeURIComponent(routeInfo.topicId)}/quizzes/${encodeURIComponent(routeInfo.quizId)}${loaded
      ? `/questions/${encodeURIComponent(String(loaded.questionNumber))}/review`
      : "?tab=questions"}`
    : "/v2/topics/content";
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
    setPreviewImageReference(null);
    setAddImagesOpen(false);
    void window.getgo.loadContentV2Route(routeInfo.topicId).then(async (data) => {
      const topicSummary = data.content.topics.find(
        (item) => item.id === routeInfo.topicId,
      );
      const quizSummary = data.content.quizzes.find(
        (item) => item.topicId === routeInfo.topicId && item.id === routeInfo.quizId,
      );
      const questionSummary = data.content.questions.find(
        (item) => item.topicId === routeInfo.topicId
          && item.quizId === routeInfo.quizId
          && (item.id === routeInfo.question
            || String(item.order + 1) === routeInfo.question),
      );
      if (!quizSummary || !questionSummary)
        throw new Error(copy.dynamicPageLoadFailed);
      const questionSummaries = data.content.questions
        .filter((item) =>
          item.topicId === routeInfo.topicId
          && item.quizId === routeInfo.quizId
          && item.type === "competition-question"
        )
        .sort((left, right) => left.order - right.order);
      const [quiz, ...storedQuestions] = await Promise.all([
        window.getgo.loadContentV2Quiz(routeInfo.topicId, routeInfo.quizId),
        ...questionSummaries.map((item) => window.getgo.loadContentV2Question(
          routeInfo.topicId, routeInfo.quizId, item.id,
        )),
      ]);
      const stored = storedQuestions.find((item) => item.id === questionSummary.id);
      if (!stored)
        throw new Error(copy.dynamicPageLoadFailed);
      if (stored.type !== "competition-question")
        throw new Error(copy.dynamicPageLoadFailed);
      const record = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      if (!active) return;
      const topicRoute = `/v2/topics/content/${encodeURIComponent(routeInfo.topicId)}`;
      const quizQuestionsRoute = `${topicRoute}/quizzes/${encodeURIComponent(routeInfo.quizId)}?tab=questions`;
      const questionDetailRoute = `${topicRoute}/quizzes/${encodeURIComponent(routeInfo.quizId)}`
        + `/questions/${encodeURIComponent(String(record.question_no))}/review`;
      const breadcrumbs: ui.BreadcrumbItem[] = [
        {
          label: (locale === "vi" ? vi : en).v2Dashboard.topics,
          onClick: () => onNavigate("/v2/topics/content"),
        },
        {
          label: topicSummary
            ? localizedText(topicSummary.localizedTitle ?? topicSummary.title, locale)
            : routeInfo.topicId,
          onClick: () => onNavigate(topicRoute),
        },
        {
          label: quiz.title,
          onClick: () => onNavigate(quizQuestionsRoute),
        },
        {
          label: copy.questionLabel.replace("{number}", String(record.question_no)),
          onClick: () => onNavigate(questionDetailRoute),
        },
      ];
      setLoaded({
        stored,
        quiz,
        manifestPath: quizSummary.filePath,
        questionNumber: Number(record.question_no),
        breadcrumbs,
        navigationItems: questionSummaries.map((item, index) => {
          const navigationQuestion = storedQuestions[index];
          return {
            value: item.id,
            label: copy.questionLabel.replace("{number}", String(item.order + 1)),
            description: item.category,
            reviewed: navigationQuestion?.type === "competition-question"
              && Boolean(navigationQuestion.reviewStages?.dynamic),
          };
        }),
      });
      setDraft(structuredClone(
        record.advancedDynamic ? record : questionService.createDynamicDraft(record),
      ));
    }).catch(() => {
      if (active) setError(copy.dynamicPageLoadFailed);
    }).finally(() => {
      if (active) setLoadingQuestion(false);
    });
    return () => { active = false; };
  }, [copy.dynamicPageLoadFailed, copy.questionLabel, locale, onNavigate, routeInfo]);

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

  const persist = useCallback(async (dynamicReviewed: boolean, requireDirty: boolean) => {
    if (!routeInfo || !loaded || !draft || requireDirty && !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const reviewStages = {
        static: Boolean(draft.reviewStages?.static),
        dynamic: dynamicReviewed,
      };
      const candidate = withQuestionStatus({
        ...draft,
        reviewStages,
      }, reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
      if (
        reviewStages.static
        && reviewStages.dynamic
        && !(await confirmContentSafetyReview(window.getgo, candidate, locale))
      ) return;
      const stored = await saveContentV2ManagerQuestion(
        routeInfo.topicId,
        routeInfo.quizId,
        loaded.stored,
        candidate,
      );
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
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
    } catch {
      setError(copy.dynamicSaveFailed);
      toast.show({ title: copy.dynamicSaveFailed, variant: "error" });
    } finally {
      setSaving(false);
    }
  }, [copy, dirty, draft, loaded, locale, routeInfo, saving, toast]);
  const save = useCallback(
    () => persist(false, true),
    [persist],
  );
  ui.useSaveShortcut({ enabled: dirty && !saving, onSave: () => void save() });

  if (!routeInfo || error && !loaded)
    return <ui.ErrorFrame message={error ?? copy.dynamicPageLoadFailed} />;
  if (!loaded || !draft)
    return <ui.PageLoading label={copy.dynamicPageLoading} />;

  const discard = () => setDraft(structuredClone(initialDraft!));
  const dynamicReviewed = Boolean(draft.reviewStages?.dynamic);
  const resetDynamicCode = async () => {
    if (!window.confirm(copy.resetDynamicCodeConfirmation)) return;
    const { advancedDynamic: _advancedDynamic, ...staticRecord } = draft;
    const reset = questionService.createDynamicDraft(
      staticRecord as ContestQuizQuestionRecord,
    );
    const resetDraft = withQuestionStatus({
      ...reset,
      reviewStages: {
        static: Boolean(reset.reviewStages?.static),
        dynamic: false,
      },
    }, "pending");
    setDraft(await formatQuestionCode(resetDraft) as ContestQuizQuestionRecord);
    setOriginalPreviewRevision((current) => current + 1);
  };
  const navigateQuestion = (questionId: string) => {
    if (!routeInfo || questionId === loaded.stored.id) return;
    if (dirty && !window.confirm(copy.dynamicNavigateUnsaved)) return;
    setLoadingQuestion(true);
    onNavigate(
      `/v2/topics/content/${encodeURIComponent(routeInfo.topicId)}`
      + `/quizzes/${encodeURIComponent(routeInfo.quizId)}`
      + `/dynamic-questions/${encodeURIComponent(questionId)}/edit`,
    );
  };
  const replacePreviewImage = async (nextReference: string) => {
    if (!previewImageReference || !draft.advancedDynamic) return;
    if (previewImageReference === nextReference) return;
    const replacement = replaceDynamicQuestionAssetReference(
      draft,
      previewImageReference,
      nextReference,
    );
    const { replacements } = replacement;
    if (!replacements) {
      toast.show({
        title: copy.dynamicImageReplaceFailed,
        description: copy.dynamicImageReferenceNotFound,
        variant: "error",
      });
      return;
    }
    const next = await formatQuestionCode(withQuestionStatus({
      ...replacement.record,
      reviewStages: {
        static: Boolean(draft.reviewStages?.static),
        dynamic: false,
      },
    }, "pending")) as ContestQuizQuestionRecord;
    setDraft(next);
    setOriginalPreviewRevision((current) => current + 1);
  };
  const addQuestionImages = async (references: string[]) => {
    const addition = addDynamicQuestionAssetReferences(draft, references);
    if (!addition.additions) {
      toast.show({
        title: copy.imagePicker.addFailed,
        variant: "error",
      });
      return;
    }
    const next = await formatQuestionCode(withQuestionStatus({
      ...addition.record,
      reviewStages: {
        static: Boolean(draft.reviewStages?.static),
        dynamic: false,
      },
    }, "pending")) as ContestQuizQuestionRecord;
    setDraft(next);
    setOriginalPreviewRevision((current) => current + 1);
  };

  return <section className="question-detail-page v2-dynamic-question-edit-page">
    <ui.PageHeader
      className="quiz-compare-page-header"
      eyebrow={contentCopy.questionDetail}
      breadcrumbs={loaded.breadcrumbs}
      title={copy.dynamicPanel}
      description={copy.dynamicEditPageDescription.replace(
        "{number}",
        String(loaded.questionNumber),
      )}
      actions={
        <ui.Button
          variant="outline"
          color="neutral"
          className={`dynamic-review-action${dynamicReviewed ? " is-reviewed" : ""}`}
          icon={<Check />}
          loading={saving}
          disabled={saving}
          title={dynamicReviewed ? copy.unverifyDynamicQuestion : copy.verifyDynamicQuestion}
          onClick={() => void persist(!dynamicReviewed, false)}
        >{dynamicReviewed ? copy.verifiedAction : copy.verifyAction}</ui.Button>
      }
      navigation={
        <ui.QuestionNavigator
          value={loaded.stored.id}
          items={loaded.navigationItems ?? []}
          disabled={saving || loadingQuestion}
          onValueChange={navigateQuestion}
        />
      }
    />
    {error && <ui.ErrorFrame message={error} />}
    <AdvancedQuestionEditor
      key={loaded.stored.id}
      layout="comparison"
      originalPreviewRevision={originalPreviewRevision}
      codeRevision={originalPreviewRevision}
      aiPromptless
      aiLeadingActions={<ui.Button
        variant="outline"
        color="danger"
        icon={<RefreshCcw />}
        disabled={saving || loadingQuestion}
        title={copy.resetDynamicCodeDescription}
        onClick={() => void resetDynamicCode()}
      >{copy.resetCodeAction}</ui.Button>}
      aiTrailingActions={<>
        <ui.Button
          variant="outline"
          color="neutral"
          icon={<RotateCcw />}
          disabled={!dirty || saving}
          title={copy.discardDynamicEdit}
          onClick={discard}
        >{copy.discardAction}</ui.Button>
        <ui.Button
          variant="solid"
          color="primary"
          icon={<Save />}
          loading={saving}
          disabled={!dirty || saving}
          title={copy.saveDynamicEdit}
          onClick={() => void save()}
        >{copy.saveAction}</ui.Button>
      </>}
      record={draft}
      path={`${loaded.manifestPath}/questions/${loaded.stored.id}`}
      manifestPath={loaded.manifestPath}
      context={{
        topicId: routeInfo.topicId,
        quizId: routeInfo.quizId,
        title: loaded.quiz.title,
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
      onChange={(next) => setDraft(withQuestionStatus({
        ...next,
        reviewStages: {
          static: Boolean(next.reviewStages?.static),
          dynamic: false,
        },
      }, "pending"))}
      onSave={() => void save()}
      onPreviewImageClick={setPreviewImageReference}
      onAddQuestionImages={() => setAddImagesOpen(true)}
    />
    {(previewImageReference || addImagesOpen) && <PdfExtractedImagePickerDialog
      manifestPath={loaded.manifestPath}
      {...(previewImageReference
        ? { selectImage: replacePreviewImage }
        : { addImages: addQuestionImages })}
      copy={copy.imagePicker}
      onClose={() => {
        setPreviewImageReference(null);
        setAddImagesOpen(false);
      }}
    />}
  </section>;
}
