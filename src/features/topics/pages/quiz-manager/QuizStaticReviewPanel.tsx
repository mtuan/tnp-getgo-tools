import { useEffect, useState } from "react";
import { Pencil, RefreshCw, Save, SlidersHorizontal, X } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";
import { reflectDynamicIntoExistingStaticFields } from "../../../quiz-editor/domain/reflect-dynamic-static-fields";

type StaticReviewCopy = InlineQuestionEditorCopy & {
  staticQuestion: string;
  editQuestion: string;
  questionLabel: string;
  markStaticReviewed: string;
  markStaticPending: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
  advancedEdit: string;
  reflectDynamicQuestion: string;
};

export function QuizStaticReviewPanel({
  locale,
  record,
  preview,
  dynamicPreview,
  manifestPath,
  hasSourcePdf,
  supportedLanguages,
  copy,
  reviewPending,
  reviewDisabled,
  onToggleReviewed,
  onSave,
  onAdvancedEdit,
}: {
  locale: "en" | "vi";
  record: ContestQuizQuestionRecord;
  preview: GeneratedQuestion;
  dynamicPreview?: GeneratedQuestion;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  copy: StaticReviewCopy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  onToggleReviewed(): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
  onAdvancedEdit(record: ContestQuizQuestionRecord): void;
}) {
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(null);
    setError(null);
  }, [record.question_no]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const reflectDynamic = () => {
    if (!dynamicPreview) return;
    setDraft((current) => reflectDynamicIntoExistingStaticFields(
      record,
      current ?? structuredClone(record),
      dynamicPreview.question,
    ));
    setError(null);
  };
  const save = async (next: ContestQuizQuestionRecord) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="quiz-review-panel">
      <header>
        <h2>{copy.staticQuestion}</h2>
        <span className="question-preview-actions">
          {draft ? (
            <>
              <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => { setDraft(null); setError(null); }} />
              <ui.Button variant="icon" title={copy.reflectDynamicQuestion} aria-label={copy.reflectDynamicQuestion} icon={<RefreshCw size={16} />} disabled={saving || !dynamicPreview} onClick={reflectDynamic} />
              <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={() => onAdvancedEdit(draft)} />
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
        {draft
          ? <QuestionInlinePreviewEditor draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} />
          : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={preview.question} params={preview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} choiceLayout="horizontal" density="compact" />}
      </div>
    </section>
  );
}
