import { History, Pencil, Zap } from "lucide-react";
import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import type { QuestionContentMatchResult } from "../../../quiz-editor/domain/question-comparison";
import { QuestionMatchIndicator } from "../../../quiz-editor/components/QuestionMatchIndicator";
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
  record,
  generated,
  matchResult,
  generationError,
  manifestPath,
  supportedLanguages,
  copy,
  reviewPending,
  reviewDisabled,
  generationMode,
  onToggleReviewed,
  onGenerate,
  onEdit,
}: {
  record: ContestQuizQuestionRecord;
  generated?: GeneratedQuestion;
  matchResult: QuestionContentMatchResult | null;
  generationError?: string;
  manifestPath: string;
  supportedLanguages: Array<"en" | "vi">;
  copy: Copy;
  reviewPending: boolean;
  reviewDisabled: boolean;
  generationMode?: "original" | "dynamic";
  onToggleReviewed(): void;
  onGenerate(mode: "original" | "dynamic"): void;
  onEdit(): void;
}) {
  return <section className="quiz-review-panel">
    <header>
      <h2 className="question-match-title">
        <span>{copy.dynamicQuestion}</span>
        <QuestionMatchIndicator result={matchResult} copy={copy} />
      </h2>
      <span className="question-preview-actions">
        <QuizReviewToggle reviewed={Boolean(record.reviewStages?.dynamic)} pending={reviewPending} disabled={reviewDisabled} reviewedLabel={copy.markDynamicReviewed} pendingLabel={copy.markDynamicPending} onToggle={onToggleReviewed} />
        <ui.Button variant="icon" color="primary" title={copy.editQuestion} aria-label={copy.editQuestion} icon={<Pencil size={16} />} onClick={onEdit} />
        <ui.Button variant="icon" title={copy.generateOriginal} aria-label={copy.generateOriginal} icon={<History size={16} />} loading={generationMode === "original"} disabled={Boolean(generationMode)} onClick={() => onGenerate("original")} />
        <ui.Button variant="icon" title={copy.generateQuestion} aria-label={copy.generateQuestion} icon={<Zap size={16} />} loading={generationMode === "dynamic"} disabled={Boolean(generationMode)} onClick={() => onGenerate("dynamic")} />
      </span>
    </header>
    <div className="quiz-review-panel-content">
      {generationError || !generated
        ? <ui.ErrorFrame message={`${copy.questionFailed} ${generationError ?? ""}`.trim()} />
        : <ui.QuestionPreview heading={copy.questionLabel.replace("{number}", String(record.question_no))} question={generated.question} params={generated.params} manifestPath={manifestPath} supportedLanguages={supportedLanguages} choiceLayout="horizontal" density="compact" />}
    </div>
  </section>;
}
