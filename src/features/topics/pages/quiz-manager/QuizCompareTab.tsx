import { useEffect, useMemo, useRef, useState } from "react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { formatAuthoringChoice, questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { questionHasDynamicParams } from "../../../quiz-editor/domain/question-dynamics";
import { questionContentMatchResult } from "../../../quiz-editor/domain/question-comparison";
import { QuizStaticReviewPanel } from "./QuizStaticReviewPanel";
import { QuizDynamicReviewPanel } from "./QuizDynamicReviewPanel";

type CompareMode = "original" | "dynamic";
export type CompareCopy = {
  generateOriginal: string;
  generateQuestion: string;
  reflectStaticQuestion: string;
  reflectStaticFailed: string;
  reflectDynamicQuestion: string;
  aiAnswer: string;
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
  comparisonWhitespaceHint: string;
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
  uploadImage: string;
  changeChoiceToValue: string;
  deleteImage: string;
  imageUploadFailed: string;
  editImageLabel: string;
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
  let generated: GeneratedQuestion;
  if (record.authoringMode === "reference")
    generated = await questionService.generateReference(record, questions, sharedCode, original);
  else if (questionHasDynamicParams(record.advancedDynamic))
    generated = await questionService.generateDynamic(record, original, sharedCode);
  else
    generated = questionService.loadStatic(record);
  const recordImages = Array.isArray(record.image_datas)
    ? record.image_datas.filter((value): value is string => typeof value === "string")
    : [];
  if (!recordImages.length) return generated;
  const generatedImages = Array.isArray(generated.question.image_datas)
    ? generated.question.image_datas.filter((value): value is string => typeof value === "string")
    : [];
  return {
    ...generated,
    question: {
      ...generated.question,
      image_datas: Array.from(new Set([...generatedImages, ...recordImages])),
    },
  };
}

export function QuizCompareTab({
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
}: {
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
  dynamicEditRoute(record: ContestQuizQuestionRecord): string;
}) {
  const [previews, setPreviews] = useState<PreviewResult[] | null>(null);
  const [pendingReviewStage, setPendingReviewStage] = useState<"static" | "dynamic" | null>(null);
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
  const panelCount = sourceAvailable ? 3 : 2;
  const activePreview = previews?.find(
    (preview) => String(preview.record.question_no) === String(activeRecord?.question_no),
  ) ?? previews?.[0];
  const toggleReviewed = async (stage: "static" | "dynamic") => {
    if (!activePreview || pendingReviewStage) return;
    const reviewed = Boolean(activePreview.record.reviewStages?.[stage]);
    setPendingReviewStage(stage);
    try {
      await onToggleReviewed(activePreview.record, stage, !reviewed);
    } finally {
      setPendingReviewStage(null);
    }
  };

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
  }, [sharedCode, sortedQuestions]);

  return (
    <div className="quiz-review-workspace">
      {!previews ? (
        <ui.PageLoading label={copy.loading} className="quiz-compare-loading" />
      ) : !activePreview ? (
        <ui.PanelBody><p className="quiz-compare-empty">{copy.empty}</p></ui.PanelBody>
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
          <QuizStaticReviewPanel
            locale={locale}
            record={activePreview.record}
            preview={activePreview.staticGenerated}
            dynamicPreview={activePreview.generatedMode === "original" ? activePreview.generated : undefined}
            manifestPath={manifestPath}
            hasSourcePdf={hasSourcePdf}
            supportedLanguages={supportedLanguages}
            aiContext={aiContext}
            aiRoute={dynamicEditRoute(activePreview.record).replace(/\/dynamic$/, "")}
            copy={copy}
            reviewPending={pendingReviewStage === "static"}
            reviewDisabled={pendingReviewStage !== null}
            onToggleReviewed={() => void toggleReviewed("static")}
            onSave={onSaveStaticQuestion}
            onAdvancedEdit={onEditStaticQuestion}
          />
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
            reviewPending={pendingReviewStage === "dynamic"}
            reviewDisabled={pendingReviewStage !== null}
            onToggleReviewed={() => void toggleReviewed("dynamic")}
            onEdit={() => onEditDynamicQuestion(activePreview.record)}
            onSaveInline={(edited, original) => onSaveDynamicQuestion(activePreview.record, original, edited)}
            onSaveDraft={onSaveReflectedQuestion}
            onSaveAiInstruction={onSaveAiInstruction}
            onGenerateDraft={(draft, mode) => generateQuestion(draft, sortedQuestions, sharedCode, mode)}
            aiContext={aiContext}
            aiRoute={dynamicEditRoute(activePreview.record)}
          />
        </div>
      )}
    </div>
  );
}
