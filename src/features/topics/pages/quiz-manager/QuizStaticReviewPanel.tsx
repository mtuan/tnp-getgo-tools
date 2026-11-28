import { useEffect, useState, type FormEvent } from "react";
import { Pencil, Save, SlidersHorizontal, X } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { StaticQuestionEditor } from "../../../quiz-editor/components/StaticQuestionEditor";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";

type StaticReviewCopy = InlineQuestionEditorCopy & {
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
};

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
  useEffect(() => {
    setDraft(null);
    setAdvancedDraft(null);
    setError(null);
  }, [record.question_no]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const advancedDirty = Boolean(advancedDraft && JSON.stringify(advancedDraft) !== JSON.stringify(record));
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
        {draft
          ? <QuestionInlinePreviewEditor draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} copy={copy} />
          : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={preview.question} params={preview.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} choiceLayout="horizontal" density="compact" />}
      </div>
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
