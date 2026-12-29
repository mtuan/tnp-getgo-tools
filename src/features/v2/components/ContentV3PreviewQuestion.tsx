import { QuestionHeading } from "../../quiz-editor/components/QuestionHeading";
import { useEffect, useState } from "react";
import { History, Zap } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import type { ContentV2Question } from "../../topics/domain/content-v2";
import { toManagerQuestion } from "../../topics/pages/ContentV2QuizManager";
import { questionService, type GeneratedQuestion } from "../../quiz-editor/components/question-service";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/**
 * One question of a quiz loaded from Firebase, shown like the question editor's preview panel (same review layout,
 * in three columns: English, Vietnamese, then the shared answer). A dynamic question
 * runs its deployed compiled module: Generate makes another variant, Original uses the question's original parameters.
 */
export function ContentV3PreviewQuestion({ question, number, sharedCode, locale, supportedLanguages }: {
  question: Record<string, unknown>; number: number; sharedCode: string; locale: AppSettings["locale"];
  supportedLanguages: Array<"en" | "vi">;
}) {
  const copy = (locale === "vi" ? vi : en);
  const compiledJs = (question.dynamic as { compiledJs?: unknown } | undefined)?.compiledJs;
  const dynamic = typeof compiledJs === "string" ? compiledJs : null;
  const [preview, setPreview] = useState<GeneratedQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"original" | "random">("original");
  const show = (original: boolean) => {
    setError(null);
    try {
      if (dynamic) setPreview(questionService.generateFromCompiled(dynamic, original, sharedCode));
      else {
        // The player JSON has no authoring fields; the static fields are what loadStatic needs.
        const { dynamic: _none, ...staticOnly } = question;
        setPreview(questionService.loadStatic(toManagerQuestion(staticOnly as unknown as ContentV2Question) as ContestQuizQuestionRecord));
      }
      setMode(original ? "original" : "random");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  useEffect(() => show(true), [question]);
  // Same markup as the quiz page's question cards (QuizStaticReviewPanel in list mode).
  return <section className="quiz-review-panel">
    <header>
      <h2><QuestionHeading number={number} question={question as { marks?: unknown }} locale={locale} />{dynamic && <> <ui.StatusBadge tone="info">{mode === "original" ? copy.v2Workflow.contentV3PreviewOriginal : copy.v2Workflow.contentV3PreviewGenerated}</ui.StatusBadge></>}</h2>
      {dynamic && <span className="question-preview-actions">
        <ui.Button variant="icon" title={copy.quizCompare.generateQuestion} aria-label={copy.quizCompare.generateQuestion} icon={<Zap size={16} />} onClick={() => show(false)} />
        <ui.Button variant="icon" title={copy.v2Workflow.contentV3PreviewShowOriginal} aria-label={copy.v2Workflow.contentV3PreviewShowOriginal} icon={<History size={16} />} onClick={() => show(true)} />
      </span>}
    </header>
    <div className="quiz-review-panel-content">
      {error && <ui.ErrorFrame message={error} />}
      {preview && <ui.QuestionReviewPreview question={preview.question} params={dynamic ? preview.params : undefined}
        explanationPreferenceKey="content-v3-preview-explanation" manifestPath="" supportedLanguages={supportedLanguages} locale={locale}
        languageColumns={supportedLanguages.length > 1} />}
    </div>
  </section>;
}
