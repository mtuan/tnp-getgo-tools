import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Pencil, Save, SlidersHorizontal, X } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { StaticQuestionEditor } from "../../../quiz-editor/components/StaticQuestionEditor";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { PdfExtractedImagePickerDialog, type PdfImagePickerCopy } from "./PdfExtractedImagePickerDialog";

type StaticReviewCopy = {
  staticQuestion: string;
  editQuestion: string;
  questionLabel: string;
  markStaticReviewed: string;
  markStaticPending: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
  advancedEdit: string;
  advancedEditTitle: string;
  cancelEdit: string;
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
  chooseExtractedImage: string;
  uploadImage: string;
  deleteImage: string;
  imageUploadFailed: string;
  imagePicker: PdfImagePickerCopy;
};

type DraftImageTarget =
  | { kind: "choice"; label: string }
  | { kind: "question"; index: number };

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image."));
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

export function QuizStaticReviewPanel({
  record,
  preview,
  manifestPath,
  hasSourcePdf,
  supportedLanguages,
  copy,
  reviewPending,
  reviewDisabled,
  onToggleReviewed,
  onSave,
}: {
  record: ContestQuizQuestionRecord;
  preview: GeneratedQuestion;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  copy: StaticReviewCopy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  onToggleReviewed(): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
}) {
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [advancedDraft, setAdvancedDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extractedImageTarget, setExtractedImageTarget] = useState<DraftImageTarget | null>(null);
  const [uploadImageTarget, setUploadImageTarget] = useState<DraftImageTarget | null>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setDraft(null);
    setAdvancedDraft(null);
    setError(null);
    setExtractedImageTarget(null);
    setUploadImageTarget(null);
  }, [record.question_no]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const advancedDirty = Boolean(advancedDraft && JSON.stringify(advancedDraft) !== JSON.stringify(record));
  const displayedPreview = useMemo(() => draft ? questionService.loadStatic(draft) : preview, [draft, preview]);
  const save = async (next: ContestQuizQuestionRecord) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      setDraft(null);
      setAdvancedDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  const openAdvanced = () => setAdvancedDraft(structuredClone(draft ?? record));
  const updateDraftText = (language: "en" | "vi", value: string) => setDraft((current) => current ? { ...current, [language === "en" ? "text_en" : "text_vn"]: value } : current);
  const updateDraftExplanation = (language: "en" | "vi", value: string) => setDraft((current) => current ? { ...current, explanation: { ...explanationOf(current), [language]: value } } : current);
  const updateDraftChoice = (label: string, value: string) => setDraft((current) => {
    if (!current) return current;
    const answer = answerOf(current);
    const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices) ? answer.choices as Record<string, unknown> : {};
    return { ...current, answer: { ...answer, choices: { ...choices, [label]: value } } };
  });
  const updateDraftQuestionImage = (index: number, value: string) => setDraft((current) => {
    if (!current) return current;
    const images = Array.isArray(current.image_datas) ? [...current.image_datas] : [];
    images[index] = value;
    return { ...current, image_datas: images };
  });
  const deleteDraftQuestionImage = (index: number) => setDraft((current) => {
    if (!current) return current;
    const images = Array.isArray(current.image_datas) ? current.image_datas.filter((_, imageIndex) => imageIndex !== index) : [];
    return { ...current, image_datas: images };
  });
  const setDraftCorrectChoice = (label: string) => setDraft((current) => current ? { ...current, answer: { ...answerOf(current), correct: label } } : current);
  const setDraftOtherChoice = (label: string | undefined) => setDraft((current) => {
    if (!current) return current;
    const answer = { ...answerOf(current) };
    if (label) {
      answer.otherChoiceKey = label;
      const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
        ? answer.choices as Record<string, unknown>
        : {};
      if (isImageChoiceValue(choices[label])) {
        answer.choices = { ...choices, [label]: "" };
      }
    } else {
      delete answer.otherChoiceKey;
    }
    return { ...current, answer };
  });
  const chooseUpload = (target: DraftImageTarget) => {
    setUploadImageTarget(target);
    uploadInput.current?.click();
  };
  const applyUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !uploadImageTarget) return;
    try {
      if (!file.type.startsWith("image/")) throw new Error(copy.imageUploadFailed);
      const value = await readImage(file);
      if (uploadImageTarget.kind === "choice") updateDraftChoice(uploadImageTarget.label, value);
      else updateDraftQuestionImage(uploadImageTarget.index, value);
      setError(null);
    } catch (cause) {
      setError(`${copy.imageUploadFailed} ${cause instanceof Error ? cause.message : String(cause)}`.trim());
    } finally {
      setUploadImageTarget(null);
    }
  };
  const updateAdvancedFeedback = async (value: { issues: string[]; note?: string } | null) => {
    setAdvancedDraft((current) => {
      if (!current) return current;
      if (!value) {
        const next = { ...current };
        delete next.feedback;
        return next;
      }
      return { ...current, feedback: { ...value, updatedAt: new Date().toISOString() } as ContestQuizQuestionRecord["feedback"] };
    });
  };
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{copy.staticQuestion}</h2>
        <span className="question-preview-actions">
          {draft ? (
            <>
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => { setDraft(null); setError(null); }} />
              <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={openAdvanced} />
              <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!dirty} onClick={() => void save(draft)} />
            </>
          ) : (
            <>
              <QuizReviewToggle reviewed={Boolean(record.reviewStages?.static)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markStaticReviewed} pendingLabel={copy.markStaticPending} onToggle={onToggleReviewed} />
              <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={() => setDraft(structuredClone(record))} />
            </>
          )}
        </span>
      </header>
      <div className="quiz-review-panel-content">
        {error && <ui.ErrorFrame message={error} />}
        <input ref={uploadInput} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} onChange={(event) => void applyUpload(event)} />
        <ui.QuestionPreview
          heading={copy.questionLabel.replace("{number}", String(record.question_no))}
          question={displayedPreview.question}
          params={displayedPreview.params}
          manifestPath={manifestPath}
          supportedLanguages={supportedLanguages}
          choiceLayout="horizontal"
          density="compact"
          editor={draft ? {
            labels: {
              englishQuestion: copy.englishQuestion,
              vietnameseQuestion: copy.vietnameseQuestion,
              englishExplanation: copy.englishExplanation,
              vietnameseExplanation: copy.vietnameseExplanation,
              choiceLabel: copy.choiceLabel,
              choiceActions: copy.choiceActions,
              imageActions: copy.imageActions,
              addImage: copy.addImage,
              setCorrectChoice: copy.setCorrectChoice,
              setOtherChoice: copy.setOtherChoice,
              clearOtherChoice: copy.clearOtherChoice,
              chooseExtractedImage: copy.chooseExtractedImage,
              uploadImage: copy.uploadImage,
              deleteImage: copy.deleteImage,
            },
            onQuestionTextChange: updateDraftText,
            onExplanationChange: updateDraftExplanation,
            onChoiceChange: updateDraftChoice,
            onSetCorrectChoice: setDraftCorrectChoice,
            onSetOtherChoice: setDraftOtherChoice,
            onChooseExtractedImage: hasSourcePdf ? (label) => setExtractedImageTarget({ kind: "choice", label }) : undefined,
            onUploadImage: (label) => chooseUpload({ kind: "choice", label }),
            onChooseExtractedQuestionImage: hasSourcePdf ? (index) => setExtractedImageTarget({ kind: "question", index }) : undefined,
            onUploadQuestionImage: (index) => chooseUpload({ kind: "question", index }),
            onDeleteQuestionImage: deleteDraftQuestionImage,
            onAddExtractedQuestionImage: hasSourcePdf ? () => setExtractedImageTarget({ kind: "question", index: Array.isArray(draft.image_datas) ? draft.image_datas.length : 0 }) : undefined,
            onUploadNewQuestionImage: () => chooseUpload({ kind: "question", index: Array.isArray(draft.image_datas) ? draft.image_datas.length : 0 }),
          } : undefined}
        />
      </div>
      {draft && extractedImageTarget && (
        <PdfExtractedImagePickerDialog
          manifestPath={manifestPath}
          selectImage={async (reference) => {
            if (extractedImageTarget.kind === "choice") updateDraftChoice(extractedImageTarget.label, reference);
            else updateDraftQuestionImage(extractedImageTarget.index, reference);
          }}
          copy={copy.imagePicker}
          onClose={() => setExtractedImageTarget(null)}
        />
      )}
      {advancedDraft && (
        <ui.DialogFrame
          presentation="drawer"
          className="quiz-static-advanced-drawer"
          title={copy.advancedEditTitle}
          busy={saving}
          error={error}
          submitLabel={copy.saveInlineEdit}
          cancelLabel={copy.cancelEdit}
          submitDisabled={!advancedDirty}
          saveShortcut
          onClose={() => { if (!saving) setAdvancedDraft(null); }}
          onReset={() => setAdvancedDraft(structuredClone(record))}
          onSubmit={(event: FormEvent) => { event.preventDefault(); void save(advancedDraft); }}
        >
          <StaticQuestionEditor record={advancedDraft} manifestPath={manifestPath} supportedLanguages={supportedLanguages} onChange={setAdvancedDraft} onFeedbackSave={updateAdvancedFeedback} />
        </ui.DialogFrame>
      )}
    </section>
  );
}
