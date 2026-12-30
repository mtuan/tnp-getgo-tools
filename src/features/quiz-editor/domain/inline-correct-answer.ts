import { groupedAnswers, isTimeAnswer, labelledAnswers, normalizedTimeAnswer } from "@tnp/getgo-logics/domain";
import { groupFromText, isWritable, readWrittenAnswer, writtenAnswer, type AnswerQuestion } from "./answer-writing.js";
import { answerFromDraft, canWriteAnswer, inputAnswerDraft } from "./input-answer-draft.js";

const NUMERIC_ANSWER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** A number-only player field cannot take "1/3" or text, so its input type must follow the edited value. */
function withCorrect(target: Record<string, unknown>, value: string | string[]): Record<string, unknown> {
  const { accepted: _accepted, ...kept } = target;
  const next: Record<string, unknown> = { ...kept, correct: value };
  // "x = 6, y = 5" in an input that has a box for each label.
  if (typeof value === "string" && target.type !== "input" && groupedAnswers(target.correct) && groupFromText(value)) return { ...next, correct: groupFromText(value) };
  if (target.inputType === "time") {
    if (typeof value === "string" && isTimeAnswer(value)) return { ...next, correct: normalizedTimeAnswer(value) };
    // A value that is no time could never be picked, so it is typed instead.
    delete next.inputType;
    delete next.timeFormat;
  }
  // "a) 11; b) 12" is stored by label; each value then sets its own input type.
  const labelled = target.type === "input" ? labelledAnswers(value) : undefined;
  if (labelled) {
    // Variables and names, "a = 1, b = 2" and "cột: 3, hàng: 1", stay as written.
    if (labelled[0]!.label.length === 1) next.correct = Object.fromEntries(labelled.map(({ label, value: part }) => [label, part]));
    delete next.inputType;
    return next;
  }
  const values = (Array.isArray(value) ? value : [value]).map(item => item.trim()).filter(Boolean);
  if (values.every(item => NUMERIC_ANSWER.test(item))) return next;
  // Lists without a type are numeric for the player; a single answer without one is inferred from its value.
  if (Array.isArray(value)) next.inputType = "text";
  else if (next.inputType === "number") delete next.inputType;
  return next;
}

/** One of several inputs where "7 or 11" was typed: any one of the values is right. */
function withAccepted(part: Record<string, unknown>, value: string | string[]): Record<string, unknown> | undefined {
  if (typeof value !== "string" || part.type === "multiple_answer" || part.inputType === "dropdown") return undefined;
  const { node } = readWrittenAnswer(value);
  if (node?.kind !== "value" || !node.accepted) return undefined;
  const { accepted: _accepted, timeFormat: _timeFormat, ...kept } = part;
  return { ...kept, correct: node.value, accepted: node.accepted, inputType: node.inputType,
    ...(node.timeFormat === "12h" ? { timeFormat: node.timeFormat } : {}), ...(node.unit ? { unit: node.unit } : {}) };
}

/** Sets a typed answer, or one part of a multiple-input answer (kept in step with the parent's list). */
export function editInlineCorrectAnswer(
  answer: Record<string, unknown>,
  value: string | string[],
  partIndex?: number,
): Record<string, unknown> {
  if (partIndex === undefined) return withCorrect(answer, value);
  const inputs = Array.isArray(answer.inputs) ? answer.inputs as Array<Record<string, unknown>> : [];
  const previous = Array.isArray(answer.correct) ? answer.correct as unknown[] : [];
  const edited = inputs[partIndex] && (withAccepted(inputs[partIndex], value) ?? withCorrect(inputs[partIndex], value));
  return {
    ...answer,
    inputs: inputs.map((part, index) => index === partIndex ? edited! : part),
    correct: inputs.map((part, index) => index === partIndex
      ? Array.isArray(value) || typeof edited?.correct === "object" ? JSON.stringify(edited!.correct) : edited?.accepted ? String(edited.correct) : value
      : previous[index] ?? (part.correct && typeof part.correct === "object" ? JSON.stringify(part.correct) : String(part.correct ?? ""))),
  };
}

/**
 * The text of the answer box when the whole answer is one value or a list, in the answer notation: `(21, 22, 23)`,
 * `"(3, 4)"`. Undefined for other answers, which show each value on its own or have settings the notation would lose.
 */
export function inlineWrittenAnswer(question: AnswerQuestion): string | undefined {
  const { answer } = question;
  if (!["input", "numeric", "text", "multiple_answer"].includes(String(answer.type)) || answer.inputType === "dropdown"
    || answer.options || Object.keys(answer.choices ?? {}).length || !canWriteAnswer(answer)) return undefined;
  if (Array.isArray(answer.correct) ? !answer.correct.length : !String(answer.correct ?? "").trim()) return "";
  const written = writtenAnswer(question);
  const kind = readWrittenAnswer(written).node?.kind;
  return kind && kind !== "object" && kind !== "items" && isWritable(question) ? written : undefined;
}

/** The answer for what was typed in the answer box. `answer` is the one from before the typing, whose settings stay. */
export function editWrittenAnswer(answer: Record<string, unknown>, typed: string): Record<string, unknown> {
  const value = typed.trim();
  const list = answer.type === "multiple_answer";
  if (!value) return list ? { ...answer, correct: [] } : withCorrect(answer, "");
  const { node } = readWrittenAnswer(value);
  // "450 km" is the number 450 with its unit beside the input.
  const plain = node?.kind === "value" && !node.unit && !node.accepted && !value.startsWith('"') && (node.inputType === "text" || node.inputType === "number") ? node : undefined;
  // "21, 22" typed over a list is still that list.
  if (list && plain && /[,;]/.test(value)) return withCorrect(answer, value.split(/[,;]/).map(item => item.trim()).filter(Boolean));
  if (!list && plain && !(plain.inputType === "number" && answer.inputType === "text")) return withCorrect(answer, value);
  // Text that cannot be read, such as "[1, 5)" or a list that is not closed yet, stays that text.
  const written = node ? value : `"${value.replace(/["\\]/g, "\\$&")}"`;
  return answerFromDraft({ ...inputAnswerDraft({ answer }), mode: "written", written }, answer);
}
