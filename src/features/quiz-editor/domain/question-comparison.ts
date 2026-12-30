import { acceptedAnswers, answerText, questionLabelledAnswers } from "@tnp/getgo-logics/domain";
import { staticAnswerType } from "./answer-types.js";
import { choiceDisplayValue, displayQuestionValue } from "./question-value-display.js";
import { parseMathText } from "@tnp/getgo-logics/quiz-builder";

type ChoiceFormatter = (answer: object, value: unknown) => unknown;

export interface ComparableQuestion {
  [key: string]: unknown;
  text_en: unknown;
  text_vn?: unknown;
  image_datas?: string[];
  answer: {
    [key: string]: unknown;
    type: string;
    correct: string | number | string[] | Record<string, string>;
    choices?: Record<string, unknown>;
    choices_vn?: Record<string, string>;
    otherChoiceKey?: string;
    inputType?: string;
    solutionRequired?: boolean;
    orderRequired?: boolean;
    separator?: string;
    unit?: string;
    inputs?: unknown;
    verify?: unknown;
  };
}

export function normalizedRenderedText(value: unknown): string {
  return displayQuestionValue(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+(?=\n|$)/g, "")
    .trim();
}

export function renderedTextMatches(left: unknown, right: unknown): boolean {
  return normalizedRenderedText(left) === normalizedRenderedText(right);
}

function rawLatexValue(latex: string): string {
  let value = latex;
  let previous = "";
  while (value !== previous) {
    previous = value;
    value = value.replace(/\\(?:overline|underline|mathrm|mathbf|mathit|mathsf|mathtt|text)\s*\{([^{}]*)\}/g, "$1");
  }
  return value.replace(/[{}]/g, "").replace(/\\[,;! ]/g, "").trim();
}

/** Flattens non-semantic math presentation while retaining the rendered value. */
export function normalizedRawRenderedText(value: unknown): string {
  return parseMathText(displayQuestionValue(value)).map((segment) => {
    if (segment.type === "math") return rawLatexValue(segment.value.latex);
    if (segment.type === "markdown") return segment.value.markdown;
    return segment.value;
  }).join("")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+(?=\n|$)/g, "")
    .trim();
}

function normalizedAsset(reference: unknown): string {
  return normalizedRenderedText(reference).split(/[?#]/, 1)[0] ?? "";
}

function normalizedValue(value: unknown, normalizeText = normalizedRenderedText): unknown {
  if (Array.isArray(value)) return value.map((child) => normalizedValue(child, normalizeText));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined && typeof child !== "function")
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, normalizedValue(child, normalizeText)]),
    );
  }
  return normalizeText(value);
}

function comparableAnswer(
  question: ComparableQuestion,
  formatChoice: ChoiceFormatter,
  normalizeText = normalizedRenderedText,
): Record<string, unknown> {
  const answer = question.answer;
  const labelled = questionLabelledAnswers(question);
  const type = labelled ? "input" : staticAnswerType(
    answer.type,
    Boolean(answer.choices && Object.keys(answer.choices).length),
  );
  const choices = answer.choices
    ? Object.fromEntries(
        Object.entries(answer.choices).map(([label, value]) => {
          const otherChoice = label === answer.otherChoiceKey;
          const displayed = choiceDisplayValue(otherChoice ? value : formatChoice(answer, value),
            otherChoice ? undefined : answer.unit);
          return [label, normalizedValue(
            displayed.trailingUnit ? { value: displayed.value, unit: displayed.trailingUnit } : displayed.value,
            normalizeText,
          )];
        }),
      )
    : undefined;
  return {
    type,
    // An answer given by label is the same stored as { a, b } or written "a) …; b) …".
    correct: normalizedValue(labelled ? answerText(answer.correct, labelled) : answer.correct, normalizeText),
    ...(choices ? { choices } : {}),
    ...(answer.choices_vn && Object.keys(answer.choices_vn).length ? { choices_vn: normalizedValue(answer.choices_vn, normalizeText) } : {}),
    ...(answer.otherChoiceKey ? { otherChoiceKey: answer.otherChoiceKey } : {}),
    ...(type === "multiple_answer"
      ? { separator: answer.separator || ";" }
      : {}),
    ...(answer.unit && !Object.keys(choices ?? {}).length ? { unit: normalizeText(answer.unit) } : {}),
    ...(answer.solutionRequired === true ? { solutionRequired: true } : {}),
    ...Object.fromEntries((["prompt_en", "prompt_vn", "label_en", "label_vn", "unit_vn", "options", "timeFormat"] as const)
      .filter(key => answer[key]).map(key => [key, normalizedValue(answer[key], normalizeText)])),
    ...(answer.inputs ? { inputs: normalizedValue(answer.inputs, normalizeText) } : {}),
    ...(answer.verify ? { verify: answer.verify } : {}),
    ...(answer.anyOrder ? { anyOrder: true } : {}),
    ...(acceptedAnswers(answer) ? { accepted: normalizedValue(acceptedAnswers(answer), normalizeText) } : {}),
  };
}

/** Compares rendered question content, answers, and explanations. */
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
  presentationOnly?: boolean;
}

export type QuestionContentDifference = {
  path: string;
  dynamicValue: unknown;
  staticValue: unknown;
};

const isScalar = (value: unknown): value is string | number | boolean =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

/** Deep equality that treats a number and its text form (70 and "70") as the same value. */
export function contentValuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (isScalar(left) && isScalar(right)) return typeof left !== "boolean" && typeof right !== "boolean" && String(left) === String(right);
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((item, index) => contentValuesEqual(item, right[index]));
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(key => contentValuesEqual(a[key], b[key]));
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Returns `next` with unchanged values put back in their original type, so an edit that
 * turns 70 into "70" (or the reverse) without changing it is not saved as a change.
 */
export function preserveUnchangedValueTypes<T>(next: T, original: unknown): T {
  if (isScalar(next) && isScalar(original)) return (contentValuesEqual(next, original) ? original : next) as T;
  if (Array.isArray(next) && Array.isArray(original))
    return next.map((item, index) => preserveUnchangedValueTypes(item, original[index])) as T;
  if (next && original && typeof next === "object" && typeof original === "object" && !Array.isArray(next) && !Array.isArray(original)) {
    const source = original as Record<string, unknown>;
    return Object.fromEntries(Object.entries(next as Record<string, unknown>)
      .map(([key, value]) => [key, key in source ? preserveUnchangedValueTypes(value, source[key]) : value])) as T;
  }
  return next;
}

export function valueDifferences(
  path: string,
  dynamicValue: unknown,
  staticValue: unknown,
): QuestionContentDifference[] {
  if (contentValuesEqual(dynamicValue, staticValue)) return [];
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
    ])).sort().flatMap((key) => valueDifferences(
      path ? `${path}.${key}` : key,
      dynamicRecord[key],
      staticRecord[key],
    ));
  }
  return [{ path, dynamicValue, staticValue }];
}

export function explanationDifferences(dynamic: unknown, original: unknown): QuestionContentDifference[] {
  const shape = (value: unknown) => {
    const data = typeof value === "string" ? { en: value } : (value ?? {}) as Record<string, unknown>;
    return { en: displayQuestionValue(data.en), vi: displayQuestionValue(data.vi), images: data.images ?? [] };
  };
  return valueDifferences("explanation", shape(dynamic), shape(original));
}

/** Returns the exact rendered fields that make the dynamic and static questions differ. */
export function questionContentDifferences(
  dynamicQuestion: ComparableQuestion,
  staticQuestion: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): QuestionContentDifference[] {
  const comparable = (question: ComparableQuestion) => ({
    text_en: displayQuestionValue(question.text_en),
    text_vn: displayQuestionValue(question.text_vn),
    images: question.image_datas ?? [],
    answer: comparableAnswer(question, formatChoice, displayQuestionValue),
  });
  const dynamicOrder = Object.keys(dynamicQuestion.answer.choices ?? {});
  const staticOrder = Object.keys(staticQuestion.answer.choices ?? {});
  return [
    ...valueDifferences("", comparable(dynamicQuestion), comparable(staticQuestion)),
    ...valueDifferences("answer.choices", dynamicOrder, staticOrder),
    ...explanationDifferences(dynamicQuestion.explanation, staticQuestion.explanation),
  ];
}

/** Compares each localized question while requiring the shared media and answer to match. */
export function questionContentMatchResult(
  dynamicQuestion: ComparableQuestion,
  staticQuestion: ComparableQuestion,
  formatChoice: ChoiceFormatter,
): QuestionContentMatchResult {
  const differences = questionContentDifferences(dynamicQuestion, staticQuestion, formatChoice);
  const exact = {
    english: !differences.some(({ path }) => path !== "text_vn" && path !== "explanation.vi" && !path.startsWith("answer.choices_vn")),
    vietnamese: !differences.some(({ path }) => path !== "text_en" && path !== "explanation.en"),
  };
  if (!differences.length || differences.some(({ path }) => path.startsWith("explanation"))) return exact;
  const staticEnglish = normalizedRenderedText(staticQuestion.text_en);
  const staticVietnamese = normalizedRenderedText(staticQuestion.text_vn);

  const rawCommon = (question: ComparableQuestion) => ({
    images: (question.image_datas ?? []).map(normalizedAsset),
    answer: comparableAnswer(question, formatChoice, normalizedRawRenderedText),
  });
  const rawCommonMatches = JSON.stringify(rawCommon(dynamicQuestion))
    === JSON.stringify(rawCommon(staticQuestion));
  const rawEnglishMatches = rawCommonMatches
    && normalizedRawRenderedText(dynamicQuestion.text_en) === normalizedRawRenderedText(staticQuestion.text_en);
  const rawVietnameseMatches = rawCommonMatches
    && normalizedRawRenderedText(dynamicQuestion.text_vn) === normalizedRawRenderedText(staticQuestion.text_vn);
  const presentationOnly = staticEnglish && !staticVietnamese
    ? rawEnglishMatches
    : !staticEnglish && staticVietnamese
      ? rawVietnameseMatches
      : !staticEnglish && !staticVietnamese
        ? rawCommonMatches
        : rawEnglishMatches && rawVietnameseMatches;
  return presentationOnly ? { ...exact, presentationOnly: true } : exact;
}
