export function inputCorrectFieldType(answer: {
  correct: unknown;
  inputType?: unknown;
}): "number" | "date" | "text" {
  const inputType = ["text", "number", "date", "time", "dropdown"].includes(String(answer.inputType))
    ? String(answer.inputType)
    : "number";
  if (inputType === "date") return "date";
  if (inputType !== "number") return "text";
  const value = String(answer.correct ?? "").trim();
  return typeof answer.correct === "number" || value === "" || Number.isFinite(Number(value))
    ? "number"
    : "text";
}
