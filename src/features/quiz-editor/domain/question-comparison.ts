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
  return displayQuestionValue(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+(?=\n|$)/g, "")
    .trim();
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
  return normalizedText(value);
}

function comparableAnswer(
  question: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): Record<string, unknown> {
  const answer = question.answer;
  const type = staticAnswerType(
    answer.type,
    Boolean(answer.choices && Object.keys(answer.choices).length),
  );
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
    type,
    correct: normalizedValue(answer.correct),
    ...(choices ? { choices } : {}),
    ...(answer.otherChoiceKey ? { otherChoiceKey: answer.otherChoiceKey } : {}),
    ...(type === "multiple_answer"
      ? { separator: answer.separator || ";" }
      : {}),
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
  const result = questionContentMatchResult(
    dynamicQuestion,
    staticQuestion,
    formatChoice,
  );
  return result.english && result.vietnamese;
}

export interface QuestionContentMatchResult {
  english: boolean;
  vietnamese: boolean;
}

export type QuestionContentDifference = {
  path: string;
  dynamicValue: unknown;
  staticValue: unknown;
};

function collectDifferences(
  path: string,
  dynamicValue: unknown,
  staticValue: unknown,
): QuestionContentDifference[] {
  if (JSON.stringify(dynamicValue) === JSON.stringify(staticValue)) return [];
  if (
    dynamicValue && staticValue
    && typeof dynamicValue === "object" && typeof staticValue === "object"
    && !Array.isArray(dynamicValue) && !Array.isArray(staticValue)
  ) {
    const dynamicRecord = dynamicValue as Record<string, unknown>;
    const staticRecord = staticValue as Record<string, unknown>;
    return Array.from(new Set([
      ...Object.keys(dynamicRecord),
      ...Object.keys(staticRecord),
    ])).sort().flatMap((key) => collectDifferences(
      path ? `${path}.${key}` : key,
      dynamicRecord[key],
      staticRecord[key],
    ));
  }
  return [{ path, dynamicValue, staticValue }];
}

/** Returns the exact rendered fields that make the dynamic and static questions differ. */
export function questionContentDifferences(
  dynamicQuestion: ComparableQuestion,
  staticQuestion: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): QuestionContentDifference[] {
  const comparable = (question: ComparableQuestion) => ({
    text_en: normalizedText(question.text_en),
    text_vn: normalizedText(question.text_vn),
    images: (question.image_datas ?? []).map(normalizedAsset),
    answer: comparableAnswer(question, formatChoice),
  });
  return collectDifferences("", comparable(dynamicQuestion), comparable(staticQuestion));
}

/** Compares each localized question while requiring the shared media and answer to match. */
export function questionContentMatchResult(
  dynamicQuestion: ComparableQuestion,
  staticQuestion: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): QuestionContentMatchResult {
  const common = (question: ComparableQuestion) => ({
    images: (question.image_datas ?? []).map(normalizedAsset),
    answer: comparableAnswer(question, formatChoice),
  });
  const commonMatches = JSON.stringify(common(dynamicQuestion))
    === JSON.stringify(common(staticQuestion));
  return {
    english: commonMatches
      && normalizedText(dynamicQuestion.text_en) === normalizedText(staticQuestion.text_en),
    vietnamese: commonMatches
      && normalizedText(dynamicQuestion.text_vn) === normalizedText(staticQuestion.text_vn),
  };
}
