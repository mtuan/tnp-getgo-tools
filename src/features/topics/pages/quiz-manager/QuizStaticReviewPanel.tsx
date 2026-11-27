import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Pencil, Save, SlidersHorizontal, X } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { StaticQuestionEditor } from "../../../quiz-editor/components/StaticQuestionEditor";
import { questionService, type GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { QuizReviewToggle } from "./QuizReviewToggle";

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
  setCorrectChoice: string;
  setOtherChoice: string;
  clearOtherChoice: string;
  otherChoiceState: string;
};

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

export function QuizStaticReviewPanel({
  record,
  preview,
  manifestPath,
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
  const setDraftCorrectChoice = (label: string) => setDraft((current) => current ? { ...current, answer: { ...answerOf(current), correct: label } } : current);
  const setDraftOtherChoice = (label: string | undefined) => setDraft((current) => {
    if (!current) return current;
    const answer = { ...answerOf(current) };
    if (label) answer.otherChoiceKey = label;
    else delete answer.otherChoiceKey;
    return { ...current, answer };
  });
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
              setCorrectChoice: copy.setCorrectChoice,
              setOtherChoice: copy.setOtherChoice,
              clearOtherChoice: copy.clearOtherChoice,
              otherChoiceState: copy.otherChoiceState,
            },
            onQuestionTextChange: updateDraftText,
            onExplanationChange: updateDraftExplanation,
            onChoiceChange: updateDraftChoice,
            onSetCorrectChoice: setDraftCorrectChoice,
            onSetOtherChoice: setDraftOtherChoice,
          } : undefined}
        />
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
