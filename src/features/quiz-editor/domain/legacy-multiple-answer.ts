type EditableAnswer = Record<string, unknown> & {
  type?: unknown;
  correct?: unknown;
  inputType?: unknown;
};

/** Repairs legacy numeric answers that stored multiple accepted values in one string. */
export function normalizeLegacyMultipleAnswer<T extends EditableAnswer>(answer: T): T {
  const type = String(answer.type ?? "input");
  const inputType = String(answer.inputType ?? "number");
  if (!["input", "numeric", "text"].includes(type) || inputType !== "number") return answer;
  if (typeof answer.correct !== "string" || !answer.correct.includes(";")) return answer;
  const values = answer.correct.split(";").map((value) => value.trim());
  if (values.length < 2 || values.some((value) => !value || !Number.isFinite(Number(value)))) return answer;
  const normalized = {
    ...answer,
    type: "multiple_answer",
    correct: values,
    inputType: "number",
  };
  return normalized as T;
}
