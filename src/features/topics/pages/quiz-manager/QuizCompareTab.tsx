import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { formatAuthoringChoice, questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { questionContentMatchResult } from "../../../quiz-editor/domain/question-comparison";
import { QuizStaticReviewPanel } from "./QuizStaticReviewPanel";
import type { QuizNormalizationTargets } from "./QuizNormalizeQuestions";
import type { QuestionSearchPreview } from "./QuizSearchReplace";
import { QuizDynamicReviewPanel } from "./QuizDynamicReviewPanel";

type CompareMode = "original" | "dynamic";
export type CompareCopy = {
  generateOriginal: string;
  generateQuestion: string;
  reflectStaticQuestion: string;
  reflectStaticFailed: string;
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
  editQuestion: string;
  editAction: string;
  questionLabel: string;
  pdfTitle: string;
  loading: string;
  empty: string;
  pdfUnavailable: string;
  questionFailed: string;
  sourceQuestion: string;
  staticQuestion: string;
  dynamicQuestion: string;
  originalContentMatched: string;
  originalContentPartiallyMatched: string;
  originalContentDifferent: string;
  originalContentMatchedDescription: string;
  originalContentPartiallyMatchedDescription: string;
  originalContentDifferentDescription: string;
  originalContentPresentationMatchedDescription: string;
  comparisonDetailsTitle: string;
  comparisonDetailsDescription: string;
  comparisonDynamicValue: string;
  comparisonStaticValue: string;
  comparisonNoDifferences: string;
  comparisonExplanationEnglish: string;
  comparisonExplanationVietnamese: string;
  comparisonExplanationImages: string;
  comparisonEnglishText: string;
  comparisonVietnameseText: string;
  comparisonImages: string;
  comparisonAnswerType: string;
  comparisonCorrectAnswer: string;
  comparisonOtherChoice: string;
  comparisonChoice: string;
  comparisonAnswerField: string;
  comparisonEmptyValue: string;
  comparisonDynamicOnly: string;
  comparisonStaticOnly: string;
  comparisonAdded: string;
  comparisonUpdated: string;
  comparisonDeleted: string;
  comparisonWhitespaceHint: string;
  comparisonFix: string;
  englishLanguage: string;
  vietnameseLanguage: string;
  panelsLabel: string;
  sourcePanel: string;
  staticPanel: string;
  dynamicPanel: string;
  markStaticReviewed: string;
  markStaticPending: string;
  markDynamicReviewed: string;
  markDynamicPending: string;
  reviewUpdateFailed: string;
  reviewUpdated: string;
  reviewUpdatedDescription: string;
  reviewedState: string;
  notReviewedState: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
  normalizeQuestion: string;
  normalizeQuestionNoChanges: string;
  quickEdit: string;
  aiRegenerate: string;
  resetCodeAction: string;
  resetDynamicCodeConfirmation: string;
  discardDynamicEdit: string;
  advancedEdit: string;
  advancedEditTitle: string;
  dynamicEditTitle: string;
  saveDynamicEdit: string;
  cancelEdit: string;
  englishQuestion: string;
  vietnameseQuestion: string;
  englishExplanation: string;
  vietnameseExplanation: string;
  correctAnswer: string;
  choiceLabel: string;
  choiceActions: string;
  imageActions: string;
  addImage: string;
  setCorrectChoice: string;
  setOtherChoice: string;
  clearOtherChoice: string;
  chooseExtractedImage: string;
  chooseImage: string;
  uploadImage: string;
  changeChoiceToValue: string;
  deleteImage: string;
  imageUploadFailed: string;
  editImageLabel: string;
  insertInlineImage: string;
  imageProperties: string;
  imageWidth: string;
  imageHeight: string;
  imageScale: string;
  imageOriginalSize: string;
  imageReference: string;
  imageScaleHint: string;
  saveImageProperties: string;
  imageLabelTitle: string;
  imageLabelField: string;
  imageLabelPlaceholder: string;
  imageLabelDescription: string;
  saveImageLabel: string;
  imagePicker: import("./PdfExtractedImagePickerDialog").PdfImagePickerCopy;
  staticSaved: string;
  staticSavedDescription: string;
  staticSaveFailed: string;
  dynamicSaved: string;
  dynamicSavedDescription: string;
  dynamicSaveFailed: string;
  aiInstruction: string;
  aiInstructionDescription: string;
  aiInstructionUseLatex: string;
  aiInstructionUseLatexDescription: string;
  aiInstructionPlaceholder: string;
  aiInstructionSave: string;
  aiInstructionClear: string;
  aiInstructionSaved: string;
  aiInstructionCleared: string;
  aiInstructionSaveFailed: string;
  aiInstructionIgnoreImage: string;
  aiInstructionIgnoreImageDescription: string;
  aiInstructionFixTranslation: string;
  aiInstructionFixTranslationDescription: string;
};
type PreviewResult = {
  record: ContestQuizQuestionRecord;
  staticGenerated: GeneratedQuestion;
  generated?: GeneratedQuestion;
  generatedMode?: CompareMode;
  error?: string;
};

async function generateQuestion(
  record: ContestQuizQuestionRecord,
  questions: ContestQuizQuestionRecord[],
  sharedCode: string,
  mode: CompareMode,
): Promise<GeneratedQuestion> {
  const original = mode === "original";
  if (record.authoringMode === "reference")
    return questionService.generateReference(record, questions, sharedCode, original);
  if (record.advancedDynamic)
    return questionService.generateDynamic(record, original, sharedCode);
  return questionService.loadStatic(record);
}

export function QuizCompareTab({
  staticReview,
  normalizationTargets,
  locale,
  manifestPath,
  hasSourcePdf,
  questions,
  activeQuestionNumber,
  sharedCode = "",
  copy,
  onToggleReviewed,
  onSaveStaticQuestion,
  onSaveDynamicQuestion,
  onSaveReflectedQuestion,
  onSaveAiInstruction,
  onEditStaticQuestion,
  onEditDynamicQuestion,
  supportedLanguages,
  aiContext,
  dynamicEditRoute,
  onLocateStaticQuestion,
  staticSearchAction,
  onAdvanceToNextUnreviewed,
}: {
  staticReview: boolean;
  normalizationTargets?: QuizNormalizationTargets;
  locale: "en" | "vi";
  manifestPath: string;
  hasSourcePdf: boolean;
  questions: ContestQuizQuestionRecord[];
  activeQuestionNumber?: string;
  sharedCode?: string;
  copy: CompareCopy;
  onToggleReviewed: (record: ContestQuizQuestionRecord, stage: "static" | "dynamic", reviewed: boolean) => Promise<void>;
  onSaveStaticQuestion: (record: ContestQuizQuestionRecord) => Promise<void>;
  onSaveDynamicQuestion: (record: ContestQuizQuestionRecord, original: GeneratedQuestion, edited: ContestQuizQuestionRecord) => Promise<void>;
  onSaveReflectedQuestion: (record: ContestQuizQuestionRecord) => Promise<void>;
  onSaveAiInstruction: (record: ContestQuizQuestionRecord) => Promise<void>;
  onEditStaticQuestion(record: ContestQuizQuestionRecord): void;
  onEditDynamicQuestion(record: ContestQuizQuestionRecord): void;
  supportedLanguages: Array<"en" | "vi">;
  aiContext: Record<string, unknown>;
  onLocateStaticQuestion(record: ContestQuizQuestionRecord, card?: HTMLElement): void;
  /** Search-and-replace action in each static question panel's header, scoped to that question. */
  staticSearchAction?(record: ContestQuizQuestionRecord, onPreview: (preview: QuestionSearchPreview | null) => void): ReactNode;
  onAdvanceToNextUnreviewed(stage: "static" | "dynamic", questionNumber: string): void;
  dynamicEditRoute(record: ContestQuizQuestionRecord): string;
}) {
  const [previews, setPreviews] = useState<PreviewResult[] | null>(null);
  const staticList = useRef<HTMLDivElement>(null);
  const selectedStaticCard = useRef<HTMLDivElement>(null);
  const [pendingReview, setPendingReview] = useState<{ question: string; stage: "static" | "dynamic" } | null>(null);
  const loadAnswerJobs = useMemo(() => {
    let pending: ReturnType<typeof window.getgo.getDynamicQuestionAiJobs> | undefined;
    return () => pending ??= window.getgo.getDynamicQuestionAiJobs().finally(() => { pending = undefined; });
  }, []);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const generationVersions = useRef(new Map<string, number>());
  const previewsRef = useRef<PreviewResult[] | null>(null);
  const inputRecordsRef = useRef(new Map<string, ContestQuizQuestionRecord>());
  const inputSharedCodeRef = useRef(sharedCode);
  const sortedQuestions = useMemo(
    () => [...questions].sort((left, right) => Number(left.question_no) - Number(right.question_no)),
    [questions],
  );
  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);

  useEffect(() => {
    if (!hasSourcePdf) {
      setPdfUrl(null);
      setPdfError(null);
      return;
    }
    let active = true;
    setPdfUrl(null);
    setPdfError(null);
    let objectUrl: string | null = null;
    void window.getgo.readQuizSourcePdf(manifestPath).then((bytes) => {
      if (!active) return;
      const buffer = new Uint8Array(bytes.byteLength);
      buffer.set(bytes);
      objectUrl = URL.createObjectURL(new Blob([buffer.buffer], { type: "application/pdf" }));
      setPdfUrl(objectUrl);
    }).catch((cause) => {
      if (active) setPdfError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hasSourcePdf, manifestPath]);

  const activeRecord = sortedQuestions.find(
    (record) => String(record.question_no) === activeQuestionNumber,
  ) ?? sortedQuestions[0];
  const activeSource = activeRecord?.source && typeof activeRecord.source === "object" && !Array.isArray(activeRecord.source)
    ? activeRecord.source as { url?: unknown }
    : null;
  const sourceUrl = typeof activeSource?.url === "string"
    ? activeSource.url
    : typeof activeRecord?.src === "string"
      ? activeRecord.src
      : null;
  const sourceAvailable = hasSourcePdf || Boolean(sourceUrl);
  const panelCount = (sourceAvailable ? 1 : 0) + (staticReview ? 1 : 2);
  const activePreview = previews?.find(
    (preview) => String(preview.record.question_no) === String(activeRecord?.question_no),
  ) ?? previews?.[0];
  const selectedNumber = activePreview?.record.question_no;
  useEffect(() => {
    if (staticReview && selectedNumber !== undefined)
      selectedStaticCard.current?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [selectedNumber, staticReview]);

  const toggleReviewed = async (
    record: ContestQuizQuestionRecord,
    stage: "static" | "dynamic",
    advanceToNextUnreviewed: boolean,
  ) => {
    if (pendingReview) return;
    const reviewed = Boolean(record.reviewStages?.[stage]);
    setPendingReview({ stage, question: String(record.question_no) });
    try {
      await onToggleReviewed(record, stage, !reviewed);
      if (!reviewed && advanceToNextUnreviewed)
        onAdvanceToNextUnreviewed(stage, String(record.question_no));
    } catch {
      // The persistence owner reports the localized error. Stay on this question.
    } finally {
      setPendingReview(null);
    }
  };

  const previousCommit = useRef<{ record?: ContestQuizQuestionRecord; preview?: PreviewResult; questions: ContestQuizQuestionRecord[] } | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const previous = previousCommit.current;
    previousCommit.current = { record: activeRecord, preview: activePreview, questions };
    console.info(`[GetGo Tools][Question review] committed ${JSON.stringify({
      question: activeRecord?.question_no,
      quiz: manifestPath,
      recordChanged: previous?.record !== activeRecord,
      previewChanged: previous?.preview !== activePreview,
      questionsChanged: previous?.questions !== questions,
    })}`);
  });

  useEffect(() => {
    let active = true;
    const previousRecords = inputRecordsRef.current;
    const previousPreviews = new Map(
      (previewsRef.current ?? []).map((preview) => [String(preview.record.question_no), preview]),
    );
    const sharedCodeChanged = inputSharedCodeRef.current !== sharedCode;
    inputRecordsRef.current = new Map(
      sortedQuestions.map((record) => [String(record.question_no), record]),
    );
    inputSharedCodeRef.current = sharedCode;
    if (!previewsRef.current) {
      generationVersions.current.clear();
    }
    void Promise.all(sortedQuestions.map(async (record): Promise<PreviewResult> => {
      const key = String(record.question_no);
      const existing = previousPreviews.get(key);
      if (!sharedCodeChanged && previousRecords.get(key) === record && existing)
        return { ...existing, record };
      if (import.meta.env.DEV)
        console.info(`[GetGo Tools][Question review] generating original preview ${JSON.stringify({ quiz: manifestPath, question: key, sharedCodeChanged })}`);
      generationVersions.current.set(key, (generationVersions.current.get(key) ?? 0) + 1);
      try {
        return {
          record,
          staticGenerated: questionService.loadStatic(record),
          generated: await generateQuestion(record, sortedQuestions, sharedCode, "original"),
          generatedMode: "original",
        };
      } catch (cause) {
        return {
          record,
          staticGenerated: questionService.loadStatic(record),
          error: cause instanceof Error ? cause.message : String(cause),
        };
      }
    })).then((result) => {
      if (!active) return;
      previewsRef.current = result;
      setPreviews(result);
    });
    return () => { active = false; };
  }, [manifestPath, sharedCode, sortedQuestions]);

  return (
    <div className={`quiz-review-workspace${staticReview ? " is-static-review" : ""}`}>
      {!previews ? (
        <ui.PageLoading label={copy.loading} className="quiz-compare-loading" />
      ) : !activePreview ? (
        <ui.EmptyState title={copy.empty} />
      ) : (
        <div className={`quiz-review-panels panel-count-${panelCount}`}>
          {sourceAvailable && <section className="quiz-review-panel">
            <header><h2>{copy.sourceQuestion}</h2></header>
            <div className="quiz-review-panel-content quiz-compare-pdf-region">
              {hasSourcePdf && pdfError ? (
                <ui.PanelBody><ui.ErrorFrame message={`${copy.pdfUnavailable} ${pdfError}`} /></ui.PanelBody>
              ) : hasSourcePdf && pdfUrl ? (
                <iframe src={pdfUrl} title={copy.pdfTitle} />
              ) : sourceUrl ? (
                <webview key={sourceUrl} src={sourceUrl} partition="persist:getgo-topic-review" />
              ) : (
                <ui.PageLoading label={copy.loading} className="quiz-compare-loading" />
              )}
            </div>
          </section>}
          <div ref={staticList} className={`quiz-review-static-list${staticReview ? "" : " is-compare"}`}>
            {(staticReview ? previews : [activePreview]).map(item => (
              <div
                className="quiz-review-static-slot"
                key={String(item.record.question_no)}
                data-question-number={item.record.question_no}
                ref={staticReview && item === activePreview ? selectedStaticCard : undefined}
              >
                <QuizStaticReviewPanel
                  locale={locale}
                  record={item.record}
                  preview={item.staticGenerated}
                  dynamicPreview={item.generatedMode === "original" ? item.generated : undefined}
                  manifestPath={manifestPath}
                  hasSourcePdf={hasSourcePdf}
                  supportedLanguages={supportedLanguages}
                  aiContext={aiContext}
                  aiRoute={dynamicEditRoute(item.record).replace(/\/dynamic$/, "")}
                  copy={copy}
                  listMode={staticReview}
                  normalizationTargets={normalizationTargets}
                  loadAnswerJobs={loadAnswerJobs}
                  reviewPending={pendingReview?.stage === "static" && pendingReview.question === String(item.record.question_no)}
                  reviewDisabled={pendingReview !== null}
                  onToggleReviewed={(advance) => void toggleReviewed(item.record, "static", advance)}
                  onSave={onSaveStaticQuestion}
                  onAdvancedEdit={onEditStaticQuestion}
                  searchAction={staticSearchAction && (onPreview => staticSearchAction(item.record, onPreview))}
                  onLocateQuestion={() => {
                    const card = Array.from(staticList.current?.children ?? []).find(
                      (element): element is HTMLElement => element instanceof HTMLElement
                        && element.dataset.questionNumber === String(item.record.question_no),
                    );
                    onLocateStaticQuestion(item.record, card);
                  }}
                />
              </div>
            ))}
          </div>
          {!staticReview && (
            <QuizDynamicReviewPanel
              locale={locale}
              record={activePreview.record}
              generated={activePreview.generated}
              staticQuestion={activePreview.staticGenerated.question}
              matchResult={activePreview.generated && activePreview.generatedMode === "original" && !activePreview.error
                ? questionContentMatchResult(
                    activePreview.generated.question,
                    activePreview.staticGenerated.question,
                    formatAuthoringChoice,
                  )
                : null}
              generationError={activePreview.error}
              manifestPath={manifestPath}
              hasSourcePdf={hasSourcePdf}
              supportedLanguages={supportedLanguages}
              copy={copy}
              reviewPending={pendingReview?.stage === "dynamic" && pendingReview.question === String(activePreview.record.question_no)}
              reviewDisabled={pendingReview !== null}
              onToggleReviewed={(advance) => void toggleReviewed(activePreview.record, "dynamic", advance)}
              onEdit={() => onEditDynamicQuestion(activePreview.record)}
              onSaveInline={(edited, original) => onSaveDynamicQuestion(activePreview.record, original, edited)}
              onSaveDraft={onSaveReflectedQuestion}
              onSaveAiInstruction={onSaveAiInstruction}
              onGenerateDraft={(draft, mode) => generateQuestion(draft, sortedQuestions, sharedCode, mode)}
              aiContext={aiContext}
              aiRoute={dynamicEditRoute(activePreview.record)}
            />
          )}
        </div>
      )}
    </div>
  );
}
