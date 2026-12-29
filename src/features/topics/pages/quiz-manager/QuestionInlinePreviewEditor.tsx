import { QuestionHeading } from "../../../quiz-editor/components/QuestionHeading";
import { inlineImageAssetReferences } from "../../../../shared/domain/inline-image-asset";
import { useEffect, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { withImageReferenceChanged, imageReferenceAt, type EditableImageTarget } from "../../domain/question-image-edit";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { withTrailingEmptyInlineChoice } from "../../../quiz-editor/domain/inline-choice-editor";
import { withVietnameseChoice } from "../../../quiz-editor/domain/vietnamese-choices";
import { toggleCorrectChoiceKey } from "../../../quiz-editor/domain/choice-keys";
import { editInlineCorrectAnswer } from "../../../quiz-editor/domain/inline-correct-answer";
import { useInlineWrittenAnswer } from "../../../quiz-editor/components/useInlineWrittenAnswer";
import { InputAnswerDialog } from "../../../quiz-editor/components/InputAnswerDialog";
import { editInlineQuestionText } from "../../../quiz-editor/domain/inline-question-text";
import { PdfExtractedImagePickerDialog, type PdfImagePickerCopy } from "./PdfExtractedImagePickerDialog";
import { formatImageAssetReference, imageAssetLabel, imageAssetPath, parseImageAssetReference, withImageAssetLabel } from "../../../../shared/domain/image-asset-reference";

export type InlineQuestionEditorCopy = {
  questionLabel: string;
  englishQuestion: string;
  vietnameseQuestion: string;
  englishExplanation: string;
  vietnameseExplanation: string;
  choiceLabel: string;
  choiceActions: string;
  imageActions: string;
  addImage: string;
  setCorrectChoice: string;
  addCorrectChoice: string;
  removeCorrectChoice: string;
  setOtherChoice: string;
  clearOtherChoice: string;
  chooseImage: string;
  uploadImage: string;
  changeChoiceToValue: string;
  vietnameseChoiceLabel: string;
  addVietnameseChoice: string;
  removeVietnameseChoice: string;
  deleteImage: string;
  editImageLabel: string;
  insertInlineImage: string;
  imageProperties: string;
  resetImageSize: string;
  resetImageSizeFailed: string;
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
  imageUploadFailed: string;
  imagePicker: PdfImagePickerCopy;
};

type DraftImageTarget =
  | { kind: "choice"; label: string }
  | { kind: "question"; index: number }
  | { kind: "explanation"; index: number }
  | { kind: "inline"; apply: (reference: string) => void };

export type InlineImageChooser = (apply: (reference: string) => void) => void;

/** The asset reference the Image properties dialog would save for these values. */
function imageReferenceFromProperties(path: string, values: ui.FormValues): string {
  const width = Number(values.width) || undefined;
  const height = Number(values.height) || undefined;
  const originalSize = values.originalSize === true;
  return formatImageAssetReference({
    path, label: String(values.label ?? ""), width, height, scale: Number(values.scale) || undefined, originalSize,
    customSize: !originalSize && Boolean(width || height),
  });
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("Invalid image."));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image."));
    reader.readAsDataURL(file);
  });
}

function answerOf(record: ContestQuizQuestionRecord): Record<string, unknown> {
  return record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as Record<string, unknown>
    : { type: "input", correct: "" };
}

function explanationOf(record: ContestQuizQuestionRecord): Record<string, unknown> {
  return record.explanation && typeof record.explanation === "object" && !Array.isArray(record.explanation)
    ? record.explanation as Record<string, unknown>
    : {};
}

function explanationImagesOf(record: ContestQuizQuestionRecord): unknown[] {
  const images = explanationOf(record).images;
  return Array.isArray(images) ? images : [];
}

function isImageChoiceValue(value: unknown): value is string {
  return typeof value === "string" && (value.startsWith("asset:") || value.startsWith("data:image/"));
}

export function QuestionInlinePreviewEditor({
  draft,
  setDraft,
  manifestPath,
  hasSourcePdf,
  supportedLanguages,
  locale,
  copy,
  showHeading = true,
  preserveDynamicLogic = false,
  hideAnswer = false,
  chooseImageRef,
}: {
  draft: ContestQuizQuestionRecord;
  setDraft: Dispatch<SetStateAction<ContestQuizQuestionRecord | null>>;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  locale: "en" | "vi";
  copy: InlineQuestionEditorCopy;
  showHeading?: boolean;
  preserveDynamicLogic?: boolean;
  /** Edit text and images only (a shared context has no answer). */
  hideAnswer?: boolean;
  /** Set to a function that opens the image asset picker for an inline image, e.g. for the header Insert menu. */
  chooseImageRef?: MutableRefObject<InlineImageChooser | null>;
}) {
  const toast = ui.useToast();
  const [extractedImageTarget, setExtractedImageTarget] = useState<DraftImageTarget | null>(null);
  useEffect(() => {
    if (!chooseImageRef || preserveDynamicLogic) return;
    chooseImageRef.current = apply => setExtractedImageTarget({ kind: "inline", apply });
    return () => { chooseImageRef.current = null; };
  }, [chooseImageRef, preserveDynamicLogic]);
  const [imageProperties, setImageProperties] = useState<{ target: EditableImageTarget; path: string; values: ui.FormValues } | null>(null);
  const [editingAnswer, setEditingAnswer] = useState(false);
  const [imageLabelDraft, setImageLabelDraft] = useState<{ kind: "question" | "explanation"; index: number; initial: string; value: string } | null>(null);
  const displayedPreview: GeneratedQuestion = questionService.loadStatic(
    withTrailingEmptyInlineChoice(draft),
  );
  const writtenAnswer = useInlineWrittenAnswer({ text_en: draft.text_en, text_vn: draft.text_vn, answer: answerOf(draft) }, locale,
    answer => setDraft(current => current ? { ...current, answer } : current));

  useEffect(() => {
    setExtractedImageTarget(null);
    setEditingAnswer(false);
    setImageLabelDraft(null);
    setImageProperties(null);
  }, [draft.question_no]);

  const updateText = (language: "en" | "vi", value: string) => setDraft((current) => {
    if (!current) return current;
    return preserveDynamicLogic
      ? { ...current, [language === "en" ? "text_en" : "text_vn"]: value }
      : editInlineQuestionText(current, language, value);
  });
  const updateExplanation = (language: "en" | "vi", value: string) => setDraft((current) => current
    ? { ...current, explanation: { ...explanationOf(current), [language]: value } }
    : current);
  const updateChoice = (label: string, value: string) => setDraft((current) => {
    if (!current) return current;
    const answer = answerOf(current);
    const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
      ? answer.choices as Record<string, unknown>
      : {};
    const updatedChoices = { ...choices, [label]: value };
    const type = !preserveDynamicLogic && (answer.type === "text_choice" || answer.type === "image_choice")
      ? Object.values(updatedChoices).some(isImageChoiceValue) ? "image_choice" : "text_choice"
      : answer.type;
    const next = { ...answer, type, choices: updatedChoices };
    return { ...current, answer: isImageChoiceValue(value) ? withVietnameseChoice(next, label, undefined) : next };
  });
  const updateVietnameseChoice = (label: string, value: string | undefined) => setDraft((current) => current
    ? { ...current, answer: withVietnameseChoice(answerOf(current), label, value) }
    : current);
  const updateQuestionImage = (index: number, value: string) => setDraft((current) => {
    if (!current) return current;
    const images = Array.isArray(current.image_datas) ? [...current.image_datas] : [];
    images[index] = value;
    return { ...current, image_datas: images };
  });
  const deleteQuestionImage = (index: number) => setDraft((current) => current
    ? { ...current, image_datas: Array.isArray(current.image_datas) ? current.image_datas.filter((_, imageIndex) => imageIndex !== index) : [] }
    : current);
  const updateExplanationImage = (index: number, value: string) => setDraft((current) => {
    if (!current) return current;
    const images = [...explanationImagesOf(current)];
    images[index] = value;
    return { ...current, explanation: { ...explanationOf(current), images } };
  });
  const deleteExplanationImage = (index: number) => setDraft((current) => current
    ? { ...current, explanation: { ...explanationOf(current), images: explanationImagesOf(current).filter((_, imageIndex) => imageIndex !== index) } }
    : current);
  const editImageLabel = (kind: "question" | "explanation", index: number) => {
    const reference = kind === "question"
      ? (Array.isArray(draft.image_datas) ? draft.image_datas[index] : undefined)
      : explanationImagesOf(draft)[index];
    if (typeof reference !== "string" || !reference.startsWith("asset:")) return;
    const label = imageAssetLabel(reference);
    setImageLabelDraft({ kind, index, initial: label, value: label });
  };
  const saveImageLabel = () => {
    if (!imageLabelDraft) return;
    const { kind, index, value } = imageLabelDraft;
    if (kind === "explanation") {
      const reference = explanationImagesOf(draft)[index];
      if (typeof reference === "string") updateExplanationImage(index, withImageAssetLabel(reference, value));
    } else setDraft((current) => {
      if (!current || !Array.isArray(current.image_datas)) return current;
      const reference = current.image_datas[index];
      if (typeof reference !== "string") return current;
      const images = [...current.image_datas];
      images[index] = withImageAssetLabel(reference, value);
      return { ...current, image_datas: images };
    });
    setImageLabelDraft(null);
  };
  const applyImageTarget = (target: DraftImageTarget, value: string) => {
    if (target.kind === "inline") target.apply(value);
    else if (target.kind === "choice") updateChoice(target.label, value);
    else if (target.kind === "explanation") updateExplanationImage(target.index, value);
    else updateQuestionImage(target.index, value);
  };
  const editImageProperties = (target: EditableImageTarget) => {
    const explanation = explanationOf(draft);
    const reference = imageReferenceAt(draft, target);
    if (typeof reference !== "string") return;
    const parsed = parseImageAssetReference(reference);
    if (!parsed) return;
    const inlineTexts = target.kind === "question" ? [draft.text_en, draft.text_vn]
      : target.kind === "explanation" ? [explanation.en, explanation.vi] : [];
    const inline = inlineTexts.filter((text): text is string => typeof text === "string")
      .flatMap(inlineImageAssetReferences).find(asset => imageAssetPath(asset) === parsed.path);
    const settings = inline ? parseImageAssetReference(inline) ?? parsed : parsed;
    const authoredSize = Boolean(target.kind === "inline" || inline || settings.customSize || settings.originalSize || settings.scale);
    setImageProperties({ target, path: parsed.path, values: {
      label: parsed.label ?? "", width: authoredSize ? settings.width : undefined,
      height: authoredSize ? settings.height : undefined, scale: settings.scale,
      originalSize: Boolean(settings.originalSize),
    } });
  };
  const applyImageProperties = () => {
    if (!imageProperties) return;
    const { target, values } = imageProperties;
    setDraft(current => current && withImageReferenceChanged(current, target,
      reference => imageReferenceFromProperties(imageAssetPath(reference), values)));
    setImageProperties(null);
  };
  const resetImageSize = async (target: EditableImageTarget) => {
    const reference = imageReferenceAt(draft, target);
    if (typeof reference !== "string" || !reference.startsWith("asset:")) return;
    const questionNumber = draft.question_no;
    try {
      // An image that is not from the source PDF has no import size, so it goes back to its own pixel size.
      const size = await window.getgo.getQuizImageSourceSize(manifestPath, reference);
      setDraft(current => {
        // The question or image may have changed while the size was read.
        if (!current || current.question_no !== questionNumber || imageReferenceAt(current, target) !== reference) return current;
        return withImageReferenceChanged(current, target, value => formatImageAssetReference({
          path: imageAssetPath(value), label: imageAssetLabel(value),
          ...(size ? { ...size, customSize: true } : { originalSize: true }),
        }));
      });
    } catch (error) {
      toast.show({ title: copy.resetImageSizeFailed, description: error instanceof Error ? error.message : undefined, variant: "error" });
    }
  };
  const invalidImageProperties = imageProperties !== null && ["width", "height", "scale"].some(key => {
    const value = imageProperties.values[key];
    if (value === undefined || value === null || value === "") return false;
    const number = Number(value);
    return !Number.isFinite(number) || number <= 0 || (key !== "scale" && !Number.isInteger(number));
  });
  const setCorrectChoice = (label: string) => setDraft((current) => current
    ? { ...current, answer: { ...answerOf(current), correct: label } }
    : current);
  const toggleCorrectChoice = (label: string) => setDraft((current) => current
    ? { ...current, answer: toggleCorrectChoiceKey(answerOf(current), label) }
    : current);
  const updateCorrectAnswer = (value: string | string[], partIndex?: number) => setDraft((current) => current
    ? { ...current, answer: editInlineCorrectAnswer(answerOf(current), value, partIndex) }
    : current);
  const setOtherChoice = (label: string | undefined) => setDraft((current) => {
    if (!current) return current;
    const answer = { ...answerOf(current) };
    if (!label) delete answer.otherChoiceKey;
    else {
      answer.otherChoiceKey = label;
      const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
        ? answer.choices as Record<string, unknown>
        : {};
      if (isImageChoiceValue(choices[label])) answer.choices = { ...choices, [label]: "" };
    }
    return { ...current, answer };
  });
  return <>
    <ui.QuestionReviewPreview
      heading={showHeading ? <QuestionHeading number={draft.question_no} question={draft} locale={locale} /> : undefined}
      question={{ ...displayedPreview.question, text_en: draft.text_en, text_vn: draft.text_vn }}
      params={displayedPreview.params}
      manifestPath={manifestPath}
      supportedLanguages={supportedLanguages}
      locale={locale}
      hideAnswer={hideAnswer}
      editor={{
        labels: { ...copy, insertInlineImage: preserveDynamicLogic ? undefined : copy.insertInlineImage },
        onQuestionTextChange: updateText,
        onExplanationChange: updateExplanation,
        onChoiceChange: updateChoice,
        onVietnameseChoiceChange: updateVietnameseChoice,
        onSetCorrectChoice: setCorrectChoice,
        onToggleCorrectChoice: toggleCorrectChoice,
        // A Dynamic answer is computed by its generator, so it stays read-only here.
        onCorrectAnswerChange: preserveDynamicLogic ? undefined : updateCorrectAnswer,
        writtenAnswer: preserveDynamicLogic ? undefined : writtenAnswer,
        onEditAnswer: preserveDynamicLogic ? undefined : () => setEditingAnswer(true),
        onSetOtherChoice: setOtherChoice,
        onChooseChoiceImage: (label) => setExtractedImageTarget({ kind: "choice", label }),
        onChooseQuestionImage: (index) => setExtractedImageTarget({ kind: "question", index }),
        onDeleteQuestionImage: deleteQuestionImage,
        onEditQuestionImageLabel: (index) => editImageLabel("question", index),
        onChooseExplanationImage: (index) => setExtractedImageTarget({ kind: "explanation", index }),
        onDeleteExplanationImage: deleteExplanationImage,
        onEditExplanationImageLabel: (index) => editImageLabel("explanation", index),
        onChooseInlineImage: preserveDynamicLogic ? undefined : (apply) => setExtractedImageTarget({ kind: "inline", apply }),
        onAddExplanationImage: () => setExtractedImageTarget({ kind: "explanation", index: explanationImagesOf(draft).length }),
        onEditImageProperties: editImageProperties,
        onResetImageSize: target => void resetImageSize(target),
        onAddQuestionImage: () => setExtractedImageTarget({
          kind: "question", index: Array.isArray(draft.image_datas) ? draft.image_datas.length : 0,
        }),
        canEditChoice: preserveDynamicLogic ? (_label, value) => typeof value === "string" : undefined,
        allowChoiceStateChanges: !preserveDynamicLogic,
        allowImageCollectionChanges: !preserveDynamicLogic,
        allowImageDeletion: preserveDynamicLogic,
      }}
    />
    {editingAnswer && <InputAnswerDialog
      question={{ question_no: draft.question_no, text_en: draft.text_en, text_vn: draft.text_vn, explanation: draft.explanation, answer: answerOf(draft) }}
      manifestPath={manifestPath}
      supportedLanguages={supportedLanguages}
      locale={locale}
      imageEditor={{ labels: copy, onChooseInlineImage: apply => setExtractedImageTarget({ kind: "inline", apply }) }}
      onClose={() => setEditingAnswer(false)}
      onApply={answer => {
        setDraft(current => current ? { ...current, answer } : current);
        setEditingAnswer(false);
      }}
    />}
    {extractedImageTarget && <PdfExtractedImagePickerDialog
      manifestPath={manifestPath}
      selectImage={async (reference) => applyImageTarget(extractedImageTarget, reference)}
      hasSourcePdf={hasSourcePdf}
      upload={{
        title: copy.chooseImage,
        label: copy.uploadImage,
        failed: copy.imageUploadFailed,
        apply: async (file) => {
          if (!file.type.startsWith("image/")) throw new Error(copy.imageUploadFailed);
          const value = await readImage(file);
          applyImageTarget(extractedImageTarget, value);
        },
      }}
      copy={copy.imagePicker}
      onClose={() => setExtractedImageTarget(null)}
    />}
    {imageProperties && <ui.DialogFrame presentation="modal" title={copy.imageProperties} busy={false} error={null}
      submitLabel={copy.saveImageProperties} submitDisabled={invalidImageProperties}
      onClose={() => setImageProperties(null)} onSubmit={applyImageProperties}>
      <ui.Form fields={[
        { name: "label", type: "text", label: copy.imageLabelField, placeholder: copy.imageLabelPlaceholder },
        { name: "width", type: "number", label: copy.imageWidth, min: 1 },
        { name: "height", type: "number", label: copy.imageHeight, min: 1 },
        { name: "scale", type: "number", label: copy.imageScale, min: 0.01, step: 0.01, helper: copy.imageScaleHint },
        { name: "originalSize", type: "checkbox", label: copy.imageOriginalSize },
        { name: "reference", type: "text", label: copy.imageReference, readOnly: true },
      ]} values={{ ...imageProperties.values, reference: imageReferenceFromProperties(imageProperties.path, imageProperties.values) }} autoFocus
        onChange={(name, value) => name !== "reference" && setImageProperties(current => current ? { ...current, values: { ...current.values, [name]: value } } : current)} />
    </ui.DialogFrame>}
    {imageLabelDraft && <ui.DialogFrame presentation="modal" title={copy.imageLabelTitle} busy={false} error={null}
      submitLabel={copy.saveImageLabel}
      submitDisabled={imageLabelDraft.value.trim() === imageLabelDraft.initial}
      onClose={() => setImageLabelDraft(null)} onSubmit={saveImageLabel}>
      <ui.Form fields={[{
        name: "label", type: "text", label: copy.imageLabelField,
        placeholder: copy.imageLabelPlaceholder, helper: copy.imageLabelDescription,
      }]} values={{ label: imageLabelDraft.value }} autoFocus
        onChange={(_name, value) => setImageLabelDraft((current) => current ? { ...current, value: String(value ?? "") } : current)} />
    </ui.DialogFrame>}
  </>;
}
