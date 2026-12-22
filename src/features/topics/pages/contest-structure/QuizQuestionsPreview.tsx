import { useEffect, useState } from "react";
import * as ui from "../../../../shared/ui";
import { QuestionPreview, questionText } from "../../../../shared/ui/QuestionPreview";
import type { ContestQuizQuestionRecord, QuizQuestionRecord } from "../../../../shared/domain/models";
import { questionService } from "../../../quiz-editor/components/question-service";
import { toManagerQuestion } from "../ContentV2QuizManager";

// Contest quizzes' questions ("competition-question", "question" or none): not alphabet or pronunciation ones.
const isContestQuestion = (record: QuizQuestionRecord): record is ContestQuizQuestionRecord =>
  (record.type as string | undefined) !== "alphabet" && (record.type as string | undefined) !== "pronunciation-sound";

/** A converted quiz's questions (read only), or the reason they could not be read. */
export function useQuizQuestions(manifestPath: string | undefined) {
  const [records, setRecords] = useState<ContestQuizQuestionRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setRecords(null);
    setError(null);
    if (!manifestPath) return;
    // Content-v3 questions are read as the quiz pages read them, into the editor's records.
    window.getgo.readSavedQuizQuestions(manifestPath).then(items => {
      if (active) setRecords(items.map(item => "question" in item ? toManagerQuestion(item.question) : item.record).filter(isContestQuestion));
    },
      cause => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [manifestPath]);
  return { records, error };
}

/** A question's words (English, else Vietnamese) and its correct answer's value, as players see them. */
export function comparedQuestion(record: ContestQuizQuestionRecord): { text: string; answer: string } {
  const { question } = questionService.loadStatic(record);
  const text = questionText(question.text_en).trim() || questionText(question.text_vn);
  const answer = question.answer as { choices?: Record<string, unknown>; correct?: unknown } | undefined;
  const correct = Array.isArray(answer?.correct) ? answer.correct : [answer?.correct];
  return { text, answer: correct.map(key => questionText(answer?.choices?.[String(key)] ?? key)).join("; ") };
}

/**
 * One question as players see it (its saved Static form): one language, English where it has it; numbered, the number
 * opening its own text ("**7.** Which key…", bold so it is not read as a list, shown only); choices side by side; no
 * explanation.
 */
export function QuizQuestionCard({ record, number, manifestPath }: { record: ContestQuizQuestionRecord; number: number; manifestPath: string }) {
  const { question } = questionService.loadStatic(record);
  const english = Boolean(questionText(question.text_en).trim());
  const language = english ? "text_en" : "text_vn";
  const numbered = { ...question, [language]: `**${number}.** ${questionText(question[language])}` };
  return <section className="contest-cell-question">
    <QuestionPreview question={numbered} manifestPath={manifestPath} choiceLayout="horizontal"
      density="compact" supportedLanguages={[english ? "en" : "vi"]} locale={english ? "en" : "vi"} hideExplanation />
  </section>;
}

/** A converted quiz's questions as players see them, numbered, one after another. */
export function QuizQuestionsPreview({ manifestPath, loading, failed, empty }: { manifestPath: string; loading: string; failed: string; empty: string }) {
  const { records, error } = useQuizQuestions(manifestPath);
  if (error) return <ui.EmptyState scope="section" title={failed} description={error} />;
  if (!records) return <ui.PageLoading label={loading} />;
  if (!records.length) return <ui.EmptyState scope="section" title={empty} />;
  return <div className="contest-cell-quiz-preview">
    {records.map((record, index) => <QuizQuestionCard key={index} record={record} number={index + 1} manifestPath={manifestPath} />)}
  </div>;
}
