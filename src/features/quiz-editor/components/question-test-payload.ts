import type { IQuizQuestion } from "@tnp/getgo-logics/domain";
import { Fraction } from "@tnp/getgo-logics/quiz-builder";
import { toRuntimeQuizQuestion, type IRuntimeQuizQuestion } from "@tnp/getgo-logics/runtime";
import type { RuntimeQuestion } from "./question-service";
import { displayQuestionValue } from "../domain/question-value-display";

/** Fractions made by the generation worker arrive as plain objects; the shared conversion formats real ones. */
function reviveFractions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveFractions);
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const { n, d, value: decimal, $type } = value as Record<string, unknown>;
  if (!$type && typeof n === "number" && typeof d === "number" && d !== 0 && decimal === n / d) return new Fraction(n, d);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, reviveFractions(item)]));
}

/** The question as the GetGo app gets it, made by the same shared conversion, so its answer is checked the same way. */
export function questionTestPayload(question: RuntimeQuestion): IRuntimeQuizQuestion {
  return toRuntimeQuizQuestion({
    ...question,
    text_en: displayQuestionValue(question.text_en),
    text_vn: displayQuestionValue(question.text_vn),
    answer: reviveFractions(question.answer),
  } as unknown as IQuizQuestion);
}

/** The values of a list answer, which is stored as a JSON array. */
export function answerValues(answer: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(answer || "[]");
    return Array.isArray(parsed) ? parsed.map(item => String(item ?? "")) : [];
  } catch {
    return answer?.trim() ? [answer] : [];
  }
}

/** Nothing left empty: one value, or every value of a list. */
export function isAnswerComplete(answer: string, parts = 0): boolean {
  if (!answer.trim()) return false;
  if (!answer.trim().startsWith("[")) return true;
  const values = answerValues(answer);
  return values.length >= Math.max(1, parts) && values.every(value => value.trim() && value !== "[]");
}
