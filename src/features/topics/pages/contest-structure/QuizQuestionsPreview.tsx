import { useEffect, useState } from "react";
import * as ui from "../../../../shared/ui";
import { QuestionPreview, questionText } from "../../../../shared/ui/QuestionPreview";
import type { ContestQuizQuestionRecord, QuizQuestionRecord } from "../../../../shared/domain/models";
import { questionService } from "../../../quiz-editor/components/question-service";
import { toManagerQuestion } from "../ContentV2QuizManager";

// Contest quizzes' questions ("competition-question", "question" or none): not alphabet or pronunciation ones.
const isContestQuestion = (record: QuizQuestionRecord): record is ContestQuizQuestionRecord =>
  (record.type as string | undefined) !== "alphabet" && (record.type as string | undefined) !== "pronunciation-sound";

/** A converted quiz's questions as players see them (their saved Static form), numbered, one after another. */
export function QuizQuestionsPreview({ manifestPath, loading, failed, empty }: { manifestPath: string; loading: string; failed: string; empty: string }) {
  const [records, setRecords] = useState<ContestQuizQuestionRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setRecords(null);
    setError(null);
    // Content-v3 questions are read as the quiz pages read them, into the editor's records.
    window.getgo.readSavedQuizQuestions(manifestPath).then(items => {
      if (active) setRecords(items.map(item => "question" in item ? toManagerQuestion(item.question) : item.record).filter(isContestQuestion));
    },
      cause => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [manifestPath]);
  if (error) return <ui.EmptyState scope="section" title={failed} description={error} />;
  if (!records) return <ui.PageLoading label={loading} />;
  if (!records.length) return <ui.EmptyState scope="section" title={empty} />;
  return <div className="contest-cell-quiz-preview">
    {records.map((record, index) => {
      const { question } = questionService.loadStatic(record);
      // One language, English where the question has it; numbered; choices side by side; no explanation.
      const english = Boolean(questionText(question.text_en).trim());
      const language = english ? "text_en" : "text_vn";
      // The number opens the question's own text ("**7.** Which key…"), bold so it is not read as a list; shown only.
      const numbered = { ...question, [language]: `**${index + 1}.** ${questionText(question[language])}` };
      return <section key={index} className="contest-cell-question">
        <QuestionPreview question={numbered} manifestPath={manifestPath} choiceLayout="horizontal"
          density="compact" supportedLanguages={[english ? "en" : "vi"]} locale={english ? "en" : "vi"} hideExplanation />
      </section>;
    })}
  </div>;
}
