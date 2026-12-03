import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RefreshCcw, RotateCcw, Save } from "lucide-react";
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
import { confirmContentSafetyReview } from "../../content-safety/components/confirm-content-safety-review";
import { formatQuestionCode } from "../../quiz-editor/domain/question-dynamics";
import {
  addDynamicQuestionAssetReferences,
  replaceDynamicQuestionAssetReference,
} from "../../quiz-editor/domain/dynamic-question-assets";
import { PdfExtractedImagePickerDialog } from "../../topics/pages/quiz-manager/PdfExtractedImagePickerDialog";
import { loadV2QuestionEdit, type LoadedV2QuestionEdit } from "./load-v2-question-edit";

type Props = {
  locale: AppSettings["locale"];
  route: string;
  onNavigate?(route: string): void;
  onBackActionChange?(action: (() => void) | null): void;
  embedded?: boolean;
  onBusyChange?(busy: boolean): void;
  onQuestionSaved?(record: ContestQuizQuestionRecord): void;
  onDirtyChange?(dirty: boolean): void;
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
}: Props) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const contentCopy = (locale === "vi" ? vi : en).contentV2;
  const toast = ui.useToast();
  const routeInfo = useMemo(() => v2DynamicQuestionEditRoute(route), [route]);
  const contentBase = routeInfo?.dataset === "v3" ? "/v2/topics/content-v3" : "/v2/topics/content";
  const [loaded, setLoaded] = useState<LoadedV2QuestionEdit | null>(null);
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [originalPreviewRevision, setOriginalPreviewRevision] = useState(0);
  const [previewImageReference, setPreviewImageReference] = useState<string | null>(null);
  const [addImagesOpen, setAddImagesOpen] = useState(false);
  const [aiDraftJobId, setAiDraftJobId] = useState<string | null>(null);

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
    setPreviewImageReference(null);
    setAddImagesOpen(false);
    setAiDraftJobId(null);
    void loadV2QuestionEdit({
      routeInfo,
      locale,
      stage: "dynamic",
      onNavigate,
      loadFailed: copy.dynamicPageLoadFailed,
      questionLabel: copy.questionLabel,
    }).then((result) => {
      if (!active) return;
      setLoaded(result);
      setDraft(structuredClone(
        result.record.advancedDynamic
          ? result.record
          : questionService.createDynamicDraft(result.record),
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
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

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
        routeInfo.dataset,
      );
      const saved = toManagerQuestion(stored) as ContestQuizQuestionRecord;
      onQuestionSaved?.(saved);
      if (aiDraftJobId)
        await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "saved");
      setAiDraftJobId(null);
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
  }, [aiDraftJobId, copy, dirty, draft, loaded, locale, onQuestionSaved, routeInfo, saving, toast]);
  const save = useCallback(
    () => persist(false, true),
    [persist],
  );
  ui.useSaveShortcut({ enabled: dirty && !saving, onSave: () => void save() });

  if (!routeInfo || error && !loaded)
    return <ui.ErrorFrame message={error ?? copy.dynamicPageLoadFailed} />;
  if (!loaded || !draft)
    return <ui.PageLoading label={copy.dynamicPageLoading} />;

  const discard = async () => {
    try {
      if (aiDraftJobId)
        await window.getgo.resolveDynamicQuestionAiJobDraft(aiDraftJobId, "discarded");
      setAiDraftJobId(null);
      setDraft(structuredClone(initialDraft!));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.dynamicSaveFailed);
    }
  };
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
      `${contentBase}/${encodeURIComponent(routeInfo.topicId)}`
      + `/quizzes/${encodeURIComponent(routeInfo.quizId)}`
      + `/${encodeURIComponent(questionId)}/dynamic`,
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

  const verifyAction = <ui.Button
    variant="outline"
    color="neutral"
    className={`dynamic-review-action${dynamicReviewed ? " is-reviewed" : ""}`}
    icon={<Check />}
    loading={saving}
    disabled={saving}
    title={dynamicReviewed ? copy.unverifyDynamicQuestion : copy.verifyDynamicQuestion}
    onClick={() => void persist(!dynamicReviewed, false)}
  >{dynamicReviewed ? copy.verifiedAction : copy.verifyAction}</ui.Button>;
  const questionNavigation = <ui.QuestionNavigator
    value={loaded.stored.id}
    items={loaded.navigationItems ?? []}
    disabled={saving || loadingQuestion}
    onValueChange={navigateQuestion}
  />;

  return <section className="question-detail-page v2-dynamic-question-edit-page">
    {!embedded && <ui.PageHeader
      className="quiz-compare-page-header"
      eyebrow={contentCopy.questionDetail}
      breadcrumbs={loaded.breadcrumbs}
      title={copy.dynamicEditPageTitle}
      description={copy.dynamicEditPageDescription.replace("{number}", String(loaded.questionNumber))}
      actions={verifyAction}
      navigation={questionNavigation}
    />}
    {error && <ui.ErrorFrame message={error} />}
    <AdvancedQuestionEditor
      key={loaded.stored.id}
      aiRoute={route}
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
        {embedded && verifyAction}
        <ui.Button
          variant="outline"
          color="neutral"
          icon={<RotateCcw />}
          disabled={!dirty || saving}
          title={copy.discardDynamicEdit}
          onClick={() => void discard()}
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
      onAiDraftJobChange={setAiDraftJobId}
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
