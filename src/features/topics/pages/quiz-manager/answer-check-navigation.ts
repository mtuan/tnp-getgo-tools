import type { AnswerCheckEntry } from "../../../ai/domain/answer-checks";
import { adjacentQuestionValue } from "../../../../shared/ui/question-navigation";

type NavigationQuestion = { id: string; label: string; reviewed: boolean };

/** The navigator's questions: the checked ones and the shown one. Only those a check replaced or doubted are pending.
 * One whose newest check found another answer is highlighted, also after its review. */
export function answerCheckNavigationItems(questions: readonly NavigationQuestion[], entries: readonly AnswerCheckEntry[],
  selected: number | undefined, copy: { suggested: string; unchanged: string; changedAnswer: string; changedAnswerHint: string }) {
  const byQuestion = new Map(entries.map(entry => [entry.questionId, entry]));
  return questions.flatMap(({ id, label, reviewed }, index) => {
    const entry = byQuestion.get(id);
    if (!entry && index !== selected) return [];
    return [{ value: String(index), label, reviewed,
      // A suggestion leaves its question reviewed.
      ignoredLabel: entry?.suggestion ? copy.suggested : entry?.needsReview || reviewed ? undefined : copy.unchanged,
      ...(entry?.changedAnswer ? { highlight: { label: copy.changedAnswer, title: copy.changedAnswerHint } } : {}) }];
  });
}

/** The next pending question after the shown one, as on the Static tab: it never wraps around to earlier questions. */
export function nextPendingAnswerCheck(...[questions, entries, selected, copy]: Parameters<typeof answerCheckNavigationItems>) {
  const next = adjacentQuestionValue(answerCheckNavigationItems(questions, entries, selected, copy), String(selected), 1, true);
  return next === undefined ? undefined : Number(next);
}
