import { useState } from "react";
import { acceptedAnswers } from "@tnp/getgo-logics/domain";
import { answerRuntime, readWrittenAnswer, studentInput, type AnswerQuestion } from "../domain/answer-writing";
import { editWrittenAnswer, inlineWrittenAnswer } from "../domain/inline-correct-answer";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** The answer box as one text in the answer notation. While it is typed in, the answer always follows from the one before. */
export function useInlineWrittenAnswer(question: AnswerQuestion, locale: "en" | "vi", onChange: (answer: Record<string, unknown>) => void) {
  const copy = (locale === "vi" ? vi : en).inputAnswerEditor;
  const [typing, setTyping] = useState<{ before: Record<string, unknown>; text: string } | null>(null);
  const value = typing?.text ?? inlineWrittenAnswer(question);
  if (value === undefined) return undefined;
  const problem = value.trim() ? readWrittenAnswer(value).problem : "empty";
  const { input, count } = studentInput(answerRuntime(question, question.answer));
  return {
    value,
    // An unread answer is kept as text, so both are said.
    note: problem ? problem === "empty" ? copy.notationProblems.empty : `${copy.notationProblems[problem]} ${copy.studentGets.replace("{input}", copy.studentInputs.text)}`
      : `${copy.studentGets.replace("{input}", copy.studentInputs[input].replace("{count}", String(count)))}${acceptedAnswers(question.answer) ? ` ${copy.previewAccepted}` : ""}`,
    onChange: (text: string) => {
      const before = typing?.before ?? question.answer;
      setTyping({ before, text });
      onChange(editWrittenAnswer(before, text));
    },
    onBlur: () => setTyping(null),
  };
}
