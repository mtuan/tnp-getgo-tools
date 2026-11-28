import { staticAnswerType } from "./answer-types.js";
import { displayQuestionValue } from "./question-value-display.js";

type ChoiceFormatter = (answer: object, value: unknown) => unknown;

export interface ComparableQuestion {
  [key: string]: unknown;
  text_en: unknown;
  text_vn?: unknown;
  image_datas?: string[];
  answer: {
    [key: string]: unknown;
    type: string;
    correct: string | number | string[];
    choices?: Record<string, unknown>;
    otherChoiceKey?: string;
    inputType?: string;
    solutionRequired?: boolean;
    orderRequired?: boolean;
    separator?: string;
    unit?: string;
    inputs?: unknown;
  };
}

function normalizedText(value: unknown): string {
  return displayQuestionValue(value).replace(/\r\n?/g, "\n").trim();
}

function normalizedAsset(reference: unknown): string {
  return normalizedText(reference).split(/[?#]/, 1)[0] ?? "";
}

function normalizedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizedValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined && typeof child !== "function")
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalizedValue(child)]),
    );
  }
  if (typeof value === "string") return normalizedText(value);
  return value ?? null;
}

function comparableAnswer(
  question: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): Record<string, unknown> {
  const answer = question.answer;
  const choices = answer.choices
    ? Object.fromEntries(
        Object.entries(answer.choices).map(([label, value]) => [
          label,
          normalizedValue(
            label === answer.otherChoiceKey ? value : formatChoice(answer, value),
          ),
        ]),
      )
    : undefined;
  return {
    type: staticAnswerType(answer.type, Boolean(choices && Object.keys(choices).length)),
    correct: normalizedValue(answer.correct),
    ...(choices ? { choices } : {}),
    ...(answer.otherChoiceKey ? { otherChoiceKey: answer.otherChoiceKey } : {}),
    ...(answer.inputType ? { inputType: answer.inputType } : {}),
    ...(answer.solutionRequired !== undefined
      ? { solutionRequired: answer.solutionRequired }
      : {}),
    ...(answer.orderRequired !== undefined
      ? { orderRequired: answer.orderRequired }
      : {}),
    ...(answer.separator ? { separator: answer.separator } : {}),
    ...(answer.unit ? { unit: normalizedText(answer.unit) } : {}),
    ...(answer.inputs ? { inputs: normalizedValue(answer.inputs) } : {}),
  };
}

/** Compares only content rendered as the question, excluding generated explanations. */
export function questionContentMatches(
  dynamicQuestion: ComparableQuestion,
  staticQuestion: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): boolean {
  const comparable = (question: ComparableQuestion) => ({
    textEn: normalizedText(question.text_en),
    textVi: normalizedText(question.text_vn),
    images: (question.image_datas ?? []).map(normalizedAsset),
    answer: comparableAnswer(question, formatChoice),
  });
  return JSON.stringify(comparable(dynamicQuestion))
    === JSON.stringify(comparable(staticQuestion));
}
