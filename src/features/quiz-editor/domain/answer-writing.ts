import {
  acceptedAnswers, answerFromNotation, answerText, answerValueText, AnswerNotationError, formatAnswerNotation, isItemAnswer, notationFromAnswer, parseAnswerNotation, type AnswerNotationProblem, type IQuizQuestion, type WrittenAnswerNode,
} from "@tnp/getgo-logics/domain";
import { toRuntimeQuizQuestion, type IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";

type AnswerRecord = Record<string, unknown>;
export type AnswerQuestion = { text_en?: unknown; text_vn?: unknown; answer: AnswerRecord };

/** The question as a student gets it with this answer. */
export const answerRuntime = (question: AnswerQuestion, answer: AnswerRecord): IRuntimeQuizQuestion =>
  toRuntimeQuizQuestion({ question_no: 1, text_en: question.text_en ?? "", text_vn: question.text_vn, answer } as unknown as IQuizQuestion);

/** The right answer as one text, "7 or 11" when any one of several values is right. */
export function rightAnswerText(answer: AnswerRecord): string {
  const accepted = acceptedAnswers(answer);
  if (accepted) return accepted.join(" or ");
  return answer.correct === undefined || answer.correct === null ? "" : answerText(answer.correct);
}

/** Reads a written answer, or says what is wrong with it. */
export function readWrittenAnswer(written: string): { node: WrittenAnswerNode; problem?: undefined } | { node?: undefined; problem: AnswerNotationProblem } {
  try {
    return { node: parseAnswerNotation(written) };
  } catch (error) {
    if (error instanceof AnswerNotationError) return { problem: error.problem };
    throw error;
  }
}

/** The answer in the answer notation; empty when it has no such form. */
export function writtenAnswer(question: AnswerQuestion): string {
  const node = notationFromAnswer(question as Parameters<typeof notationFromAnswer>[0]);
  return node ? formatAnswerNotation(node) : "";
}

export const storedWrittenAnswer = (node: WrittenAnswerNode, original: AnswerRecord): AnswerRecord =>
  ({ ...answerFromNotation(node, original as Parameters<typeof answerFromNotation>[1]) });

/** Whether the notation holds the whole answer: written and read back, the student gets the same inputs and marking. */
export function isWritable(question: AnswerQuestion): boolean {
  const { node } = readWrittenAnswer(writtenAnswer(question));
  return node !== undefined
    && JSON.stringify(answerRuntime(question, storedWrittenAnswer(node, question.answer))) === JSON.stringify(answerRuntime(question, question.answer));
}

/** The values of "x = 6, y = 5" by label, for an input that has a box for each. */
export function groupFromText(text: string): Record<string, string> | undefined {
  const { node } = readWrittenAnswer(`{${text}}`);
  if (node?.kind !== "object") return undefined;
  const entries = node.fields.flatMap(({ label, sign, value }) =>
    value.kind === "value" ? [[sign === "=" && label.length > 1 ? `${label} =` : label, answerValueText(value)] as const] : []);
  return entries.length === node.fields.length ? Object.fromEntries(entries) : undefined;
}

export type StudentInput = "number" | "text" | "date" | "time" | "dropdown" | "listAny" | "listOrder" | "pickAny" | "pickOrder" | "boxes";

/** What a student gets to answer with. `count` is the number of boxes. */
export function studentInput(runtime: IRuntimeQuizQuestion): { input: StudentInput; count: number } {
  const count = (runtime.inputParts ?? []).reduce((total, part) => total + (part.fields?.length || 1), 0);
  if (count) return { input: "boxes", count };
  const ordered = runtime.orderRequired === true;
  if (isItemAnswer(runtime)) return { input: ordered ? "pickOrder" : "pickAny", count: 1 };
  if (runtime.answerType === "multiple_answer") return { input: ordered ? "listOrder" : "listAny", count: 1 };
  return { input: runtime.inputType ?? "text", count: 1 };
}
