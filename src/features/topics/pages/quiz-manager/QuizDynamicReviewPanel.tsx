import { useEffect, useState } from "react";
import { History, Pencil, RefreshCw, Save, SlidersHorizontal, X, Zap } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion, RuntimeQuestion } from "../../../quiz-editor/components/question-service";
import type { QuestionContentMatchResult } from "../../../quiz-editor/domain/question-comparison";
import { QuestionMatchIndicator } from "../../../quiz-editor/components/QuestionMatchIndicator";
import { QuestionMatchDetailsDialog, type MatchDetailsCopy } from "../../../quiz-editor/components/QuestionMatchDetailsDialog";
import { QuizReviewToggle } from "./QuizReviewToggle";
import { QuestionInlinePreviewEditor, type InlineQuestionEditorCopy } from "./QuestionInlinePreviewEditor";

type Copy = InlineQuestionEditorCopy & MatchDetailsCopy & {
  dynamicQuestion: string;
  editQuestion: string;
  discardInlineEdit: string;
  saveInlineEdit: string;
  advancedEdit: string;
  dynamicEditTitle: string;
  saveDynamicEdit: string;
  cancelEdit: string;
  questionLabel: string;
  questionFailed: string;
  generateOriginal: string;
  generateQuestion: string;
  reflectStaticQuestion: string;
  markDynamicReviewed: string;
  markDynamicPending: string;
  originalContentMatched: string;
  originalContentPartiallyMatched: string;
  originalContentDifferent: string;
  originalContentMatchedDescription: string;
  originalContentPartiallyMatchedDescription: string;
  originalContentDifferentDescription: string;
  englishLanguage: string;
  vietnameseLanguage: string;
};

export function QuizDynamicReviewPanel({
  locale,
  record,
  generated,
  staticQuestion,
  matchResult,
  generationError,
  manifestPath,
  hasSourcePdf,
  supportedLanguages,
  copy,
  reviewPending,
  reviewDisabled,
  generationMode,
  onToggleReviewed,
  onGenerate,
  onReflectStatic,
  onEdit,
  onSaveInline,
}: {
  locale: "en" | "vi";
  record: ContestQuizQuestionRecord;
  generated?: GeneratedQuestion;
  staticQuestion: RuntimeQuestion;
  matchResult: QuestionContentMatchResult | null;
  generationError?: string;
  manifestPath: string;
  hasSourcePdf: boolean;
  supportedLanguages: Array<"en" | "vi">;
  copy: Copy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  generationMode?: "original" | "dynamic" | "reflect";
  onToggleReviewed(): void;
  onGenerate(mode: "original" | "dynamic"): void;
  onReflectStatic(): void;
  onEdit(): void;
  onSaveInline(record: ContestQuizQuestionRecord, original: GeneratedQuestion): Promise<void>;
}) {
  const [draft, setDraft] = useState<ContestQuizQuestionRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  useEffect(() => {
    setDraft(null);
    setError(null);
    setComparisonOpen(false);
  }, [record.question_no]);
  const beginInlineEdit = () => {
    if (!generated) return;
    setDraft({
      ...record,
      ...generated.question,
      advancedDynamic: record.advancedDynamic,
    } as ContestQuizQuestionRecord);
    setError(null);
  };
  const dirty = Boolean(draft && generated && JSON.stringify({
    text_en: draft.text_en,
    text_vn: draft.text_vn,
    image_datas: draft.image_datas,
    answer: draft.answer,
    explanation: draft.explanation,
  }) !== JSON.stringify({
    text_en: generated.question.text_en,
    text_vn: generated.question.text_vn,
    image_datas: generated.question.image_datas,
    answer: generated.question.answer,
    explanation: generated.question.explanation,
  }));
  const save = async () => {
    if (!draft || !generated || !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveInline(draft, generated);
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  return <section className="quiz-review-panel">
    <header>
      <h2 className="question-match-title">
        <span>{copy.dynamicQuestion}</span>
        <QuestionMatchIndicator
          result={matchResult}
          copy={copy}
          onClick={generated && matchResult ? () => setComparisonOpen(true) : undefined}
        />
      </h2>
      <span className="question-preview-actions">
        {draft ? <>
          <ui.Button variant="icon" title={copy.discardInlineEdit} aria-label={copy.discardInlineEdit} icon={<X size={16} />} disabled={saving} onClick={() => { setDraft(null); setError(null); }} />
          <ui.Button variant="icon" title={copy.advancedEdit} aria-label={copy.advancedEdit} icon={<SlidersHorizontal size={16} />} disabled={saving} onClick={onEdit} />
          <ui.Button variant="icon" color="primary" title={copy.saveInlineEdit} aria-label={copy.saveInlineEdit} icon={<Save size={16} />} loading={saving} disabled={!dirty} onClick={() => void save()} />
        </> : <>
          <QuizReviewToggle reviewed={Boolean(record.reviewStages?.dynamic)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markDynamicReviewed} pendingLabel={copy.markDynamicPending} onToggle={onToggleReviewed} />
          <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} disabled={!generated || generationMode !== undefined} onClick={beginInlineEdit} />
          <ui.Button variant="icon" color="primary" title={copy.reflectStaticQuestion} aria-label={copy.reflectStaticQuestion} icon={<RefreshCw size={16} />} loading={generationMode === "reflect"} disabled={!record.advancedDynamic || !matchResult || (matchResult.english && matchResult.vietnamese) || Boolean(generationMode)} onClick={onReflectStatic} />
          <ui.Button variant="icon" title={copy.generateOriginal} aria-label={copy.generateOriginal} icon={<History size={16} />} loading={generationMode === "original"} disabled={Boolean(generationMode)} onClick={() => onGenerate("original")} />
          <ui.Button variant="icon" title={copy.generateQuestion} aria-label={copy.generateQuestion} icon={<Zap size={16} />} loading={generationMode === "dynamic"} disabled={Boolean(generationMode)} onClick={() => onGenerate("dynamic")} />
        </>}
      </span>
    </header>
    <div className="quiz-review-panel-content">
      {error && <ui.ErrorFrame message={error} />}
      {draft
        ? <QuestionInlinePreviewEditor draft={draft} setDraft={setDraft} manifestPath={manifestPath} hasSourcePdf={hasSourcePdf} supportedLanguages={supportedLanguages} locale={locale} copy={copy} preserveDynamicLogic />
        : generationError || !generated
        ? <ui.ErrorFrame message={`${copy.questionFailed} ${generationError ?? ""}`.trim()} />
        : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={generated.question} params={generated.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} locale={locale} choiceLayout="horizontal" density="compact" />}
    </div>
    {comparisonOpen && generated && <QuestionMatchDetailsDialog
      dynamicQuestion={generated.question}
      staticQuestion={staticQuestion}
      copy={copy}
      onClose={() => setComparisonOpen(false)}
    />}
  </section>;
}
