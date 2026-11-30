import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { withTrailingEmptyInlineChoice } from "../../../quiz-editor/domain/inline-choice-editor";
import { PdfExtractedImagePickerDialog, type PdfImagePickerCopy } from "./PdfExtractedImagePickerDialog";
import { imageAssetLabel, withImageAssetLabel } from "../../../../shared/domain/image-asset-reference";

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
  setOtherChoice: string;
  clearOtherChoice: string;
  chooseImage: string;
  uploadImage: string;
  changeChoiceToValue: string;
  deleteImage: string;
  editImageLabel: string;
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
  | { kind: "question"; index: number };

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
  preserveDynamicLogic = false,
}: {
  draft: ContestQuizQuestionRecord;
  setDraft: Dispatch<SetStateAction<ContestQuizQuestionRecord | null>>;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  locale: "en" | "vi";
  copy: InlineQuestionEditorCopy;
  preserveDynamicLogic?: boolean;
}) {
  const [extractedImageTarget, setExtractedImageTarget] = useState<DraftImageTarget | null>(null);
  const [imageLabelDraft, setImageLabelDraft] = useState<{ index: number; initial: string; value: string } | null>(null);
  const displayedPreview: GeneratedQuestion = questionService.loadStatic(
    withTrailingEmptyInlineChoice(draft),
  );

  useEffect(() => {
    setExtractedImageTarget(null);
    setImageLabelDraft(null);
  }, [draft.question_no]);

  const updateText = (language: "en" | "vi", value: string) => setDraft((current) => current
    ? { ...current, [language === "en" ? "text_en" : "text_vn"]: value }
    : current);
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
    return { ...current, answer: { ...answer, type, choices: updatedChoices } };
  });
  const updateQuestionImage = (index: number, value: string) => setDraft((current) => {
    if (!current) return current;
    const images = Array.isArray(current.image_datas) ? [...current.image_datas] : [];
    images[index] = value;
    return { ...current, image_datas: images };
  });
  const deleteQuestionImage = (index: number) => setDraft((current) => current
    ? { ...current, image_datas: Array.isArray(current.image_datas) ? current.image_datas.filter((_, imageIndex) => imageIndex !== index) : [] }
    : current);
  const editQuestionImageLabel = (index: number) => {
    const reference = Array.isArray(draft.image_datas) ? draft.image_datas[index] : undefined;
    if (typeof reference !== "string" || !reference.startsWith("asset:")) return;
    const label = imageAssetLabel(reference);
    setImageLabelDraft({ index, initial: label, value: label });
  };
  const saveQuestionImageLabel = () => {
    if (!imageLabelDraft) return;
    setDraft((current) => {
      if (!current || !Array.isArray(current.image_datas)) return current;
      const reference = current.image_datas[imageLabelDraft.index];
      if (typeof reference !== "string") return current;
      const images = [...current.image_datas];
      images[imageLabelDraft.index] = withImageAssetLabel(reference, imageLabelDraft.value);
      return { ...current, image_datas: images };
    });
    setImageLabelDraft(null);
  };
  const setCorrectChoice = (label: string) => setDraft((current) => current
    ? { ...current, answer: { ...answerOf(current), correct: label } }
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
    <ui.QuestionPreview
      heading={copy.questionLabel.replace("{number}", String(draft.question_no))}
      question={displayedPreview.question}
      params={displayedPreview.params}
      manifestPath={manifestPath}
      supportedLanguages={supportedLanguages}
      locale={locale}
      choiceLayout="horizontal"
      density="compact"
      editor={{
        labels: copy,
        onQuestionTextChange: updateText,
        onExplanationChange: updateExplanation,
        onChoiceChange: updateChoice,
        onSetCorrectChoice: setCorrectChoice,
        onSetOtherChoice: setOtherChoice,
        onChooseChoiceImage: (label) => setExtractedImageTarget({ kind: "choice", label }),
        onChooseQuestionImage: (index) => setExtractedImageTarget({ kind: "question", index }),
        onDeleteQuestionImage: deleteQuestionImage,
        onEditQuestionImageLabel: editQuestionImageLabel,
        onAddQuestionImage: () => setExtractedImageTarget({
          kind: "question", index: Array.isArray(draft.image_datas) ? draft.image_datas.length : 0,
        }),
        canEditChoice: preserveDynamicLogic ? (_label, value) => typeof value === "string" : undefined,
        allowChoiceStateChanges: !preserveDynamicLogic,
        allowImageCollectionChanges: !preserveDynamicLogic,
        allowImageDeletion: preserveDynamicLogic,
      }}
    />
    {extractedImageTarget && <PdfExtractedImagePickerDialog
      manifestPath={manifestPath}
      selectImage={async (reference) => {
        if (extractedImageTarget.kind === "choice") updateChoice(extractedImageTarget.label, reference);
        else updateQuestionImage(extractedImageTarget.index, reference);
      }}
      hasSourcePdf={hasSourcePdf}
      upload={{
        title: copy.chooseImage,
        label: copy.uploadImage,
        failed: copy.imageUploadFailed,
        apply: async (file) => {
          if (!file.type.startsWith("image/")) throw new Error(copy.imageUploadFailed);
          const value = await readImage(file);
          if (extractedImageTarget.kind === "choice") updateChoice(extractedImageTarget.label, value);
          else updateQuestionImage(extractedImageTarget.index, value);
        },
      }}
      copy={copy.imagePicker}
      onClose={() => setExtractedImageTarget(null)}
    />}
    {imageLabelDraft && <ui.DialogFrame presentation="modal" title={copy.imageLabelTitle} busy={false} error={null}
      submitLabel={copy.saveImageLabel}
      submitDisabled={imageLabelDraft.value.trim() === imageLabelDraft.initial}
      onClose={() => setImageLabelDraft(null)} onSubmit={saveQuestionImageLabel}>
      <ui.Form fields={[{
        name: "label", type: "text", label: copy.imageLabelField,
        placeholder: copy.imageLabelPlaceholder, helper: copy.imageLabelDescription,
      }]} values={{ label: imageLabelDraft.value }} autoFocus
        onChange={(_name, value) => setImageLabelDraft((current) => current ? { ...current, value: String(value ?? "") } : current)} />
    </ui.DialogFrame>}
  </>;
}
