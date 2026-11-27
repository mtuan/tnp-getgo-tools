import { useState, type FormEvent } from "react";
import { History, Pencil, Zap } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord, QuestionFeedback } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { AdvancedQuestionEditor } from "../../../quiz-editor/components/AdvancedQuestionEditor";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";

type Copy = {
  dynamicQuestion: string;
  editQuestion: string;
  dynamicEditTitle: string;
  saveDynamicEdit: string;
  cancelEdit: string;
  questionLabel: string;
  questionFailed: string;
  generateOriginal: string;
  generateQuestion: string;
  markDynamicReviewed: string;
  markDynamicPending: string;
};

export function QuizDynamicReviewPanel({
  record,
  generated,
  generationError,
  manifestPath,
  questionPath,
  sharedCode,
  editorContext,
  locale,
  supportedLanguages,
  copy,
  reviewPending,
  reviewDisabled,
  generationMode,
  onToggleReviewed,
  onGenerate,
  onSave,
}: {
  record: ContestQuizQuestionRecord;
  generated?: GeneratedQuestion;
  generationError?: string;
  manifestPath: string;
  questionPath: string;
  sharedCode: string;
  editorContext: Record<string, unknown>;
  locale: AppSettings["locale"];
  supportedLanguages: Array<"en" | "vi">;
  copy: Copy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  generationMode?: "original" | "dynamic";
  onToggleReviewed(): void;
  onGenerate(mode: "original" | "dynamic"): void;
  onSave(record: ContestQuizQuestionRecord): Promise<void>;
}) {
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(record));
  const openEditor = () => {
    setError(null);
    setDraft(structuredClone(record.advancedDynamic ? record : questionService.createDynamicDraft(record)));
  };
  const save = async () => {
    if (!draft || !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  const saveFeedback = async (value: Omit<QuestionFeedback, "updatedAt"> | null) => {
    setDraft((current) => {
      if (!current) return current;
      if (!value) {
        const next = { ...current };
        delete next.feedback;
        return next;
      }
      return { ...current, feedback: { ...value, updatedAt: new Date().toISOString() } };
    });
  };

  return <section className="quiz-review-panel">
    <header>
      <h2>{copy.dynamicQuestion}</h2>
      <span className="question-preview-actions">
        <QuizReviewToggle reviewed={Boolean(record.reviewStages?.dynamic)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markDynamicReviewed} pendingLabel={copy.markDynamicPending} onToggle={onToggleReviewed} />
        <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={openEditor} />
        <ui.Button variant="icon" title={copy.generateOriginal} aria-label={copy.generateOriginal} icon={<History size={16} />} loading={generationMode === "original"} disabled={Boolean(generationMode)} onClick={() => onGenerate("original")} />
        <ui.Button variant="icon" title={copy.generateQuestion} aria-label={copy.generateQuestion} icon={<Zap size={16} />} loading={generationMode === "dynamic"} disabled={Boolean(generationMode)} onClick={() => onGenerate("dynamic")} />
      </span>
    </header>
    <div className="quiz-review-panel-content">
      {generationError || !generated
        ? <ui.ErrorFrame message={`${copy.questionFailed} ${generationError ?? ""}`.trim()} />
        : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={generated.question} params={generated.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} choiceLayout="horizontal" density="compact" />}
    </div>
    {draft && <ui.DialogFrame
      presentation="drawer"
      className="quiz-dynamic-edit-drawer"
      title={copy.dynamicEditTitle}
      busy={saving}
      error={error}
      submitLabel={copy.saveDynamicEdit}
      cancelLabel={copy.cancelEdit}
      submitDisabled={!dirty}
      saveShortcut
      onClose={() => { if (!saving) setDraft(null); }}
      onReset={() => setDraft(structuredClone(record.advancedDynamic ? record : questionService.createDynamicDraft(record)))}
      onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}
    >
      <AdvancedQuestionEditor layout="drawer" record={draft} path={questionPath} manifestPath={manifestPath} context={editorContext} locale={locale} quizSharedCode={sharedCode} supportedLanguages={supportedLanguages} onChange={setDraft} onSave={() => void save()} onFeedbackSave={saveFeedback} />
    </ui.DialogFrame>}
  </section>;
}
