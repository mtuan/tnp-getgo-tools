import { useEffect, useState } from "react";
import * as ui from "../../../../shared/ui";
import { QuestionPreview } from "../../../../shared/ui/QuestionPreview";
import type { ContestQuizQuestionRecord, QuizQuestionRecord } from "../../../../shared/domain/models";
import { questionService } from "../../../quiz-editor/components/question-service";
import { toManagerQuestion } from "../ContentV2QuizManager";

// Contest quizzes' questions ("competition-question", "question" or none): not alphabet or pronunciation ones.
const isContestQuestion = (record: QuizQuestionRecord): record is ContestQuizQuestionRecord =>
  (record.type as string | undefined) !== "alphabet" && (record.type as string | undefined) !== "pronunciation-sound";

/** A converted quiz's questions as players see them (their saved Static form), one after another. */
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
      const preview = questionService.loadStatic(record);
      return <section key={index} className="contest-cell-question">
        <QuestionPreview question={preview.question} params={preview.params} manifestPath={manifestPath} />
      </section>;
    })}
  </div>;
}
