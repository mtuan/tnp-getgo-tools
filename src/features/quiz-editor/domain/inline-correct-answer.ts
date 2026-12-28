import { labelledAnswers } from "@tnp/getgo-logics/domain";

const NUMERIC_ANSWER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** A number-only player field cannot take "1/3" or text, so its input type must follow the edited value. */
function withCorrect(target: Record<string, unknown>, value: string | string[]): Record<string, unknown> {
  const next: Record<string, unknown> = { ...target, correct: value };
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

/** Sets a typed answer, or one part of a multiple-input answer (kept in step with the parent's list). */
export function editInlineCorrectAnswer(
  answer: Record<string, unknown>,
  value: string | string[],
  partIndex?: number,
): Record<string, unknown> {
  if (partIndex === undefined) return withCorrect(answer, value);
  const inputs = Array.isArray(answer.inputs) ? answer.inputs as Array<Record<string, unknown>> : [];
  const previous = Array.isArray(answer.correct) ? answer.correct as unknown[] : [];
  return {
    ...answer,
    inputs: inputs.map((part, index) => index === partIndex ? withCorrect(part, value) : part),
    correct: inputs.map((part, index) => index === partIndex
      ? Array.isArray(value) ? JSON.stringify(value) : value
      : previous[index] ?? (Array.isArray(part.correct) ? JSON.stringify(part.correct) : String(part.correct ?? ""))),
  };
}
