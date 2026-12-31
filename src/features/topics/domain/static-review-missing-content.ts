import { answerText, labelledAnswers } from "@tnp/getgo-logics/domain";
import type { ContestQuizQuestionRecord, QuizSupportedLanguage } from "../../../shared/domain/models.js";
import { isContextQuestion } from "./shared-context.js";

const fields = {
  en: { prompt: "textEn", explanation: "explanationEn" },
  vi: { prompt: "textVi", explanation: "explanationVi" },
} as const;

type MissingField = (typeof fields)[QuizSupportedLanguage]["prompt" | "explanation"];

function hasText(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function missingStaticReviewFields(
  record: ContestQuizQuestionRecord,
  languages: readonly QuizSupportedLanguage[],
) {
  const explanation = record.explanation as Partial<Record<QuizSupportedLanguage, unknown>> | undefined;
  const requiresExplanation = !isContextQuestion(record);
  const hasPicture = Array.isArray(record.image_datas) && record.image_datas.length > 0;
  // A context shown as a picture needs no text.
  if (!requiresExplanation && hasPicture) return [];
  const hasPrompt = (prompt: unknown) => Array.isArray(prompt) ? prompt.some(hasText) : hasText(prompt);
  // Neither does a question printed only as a picture. Text in one language still needs the other one.
  const pictureOnly = hasPicture && !hasPrompt(record.text_en) && !hasPrompt(record.text_vn);
  return languages.flatMap(language => {
    const prompt = language === "en" ? record.text_en : record.text_vn;
    const missing: MissingField[] = [];
    if (!pictureOnly && !hasPrompt(prompt)) missing.push(fields[language].prompt);
    if (requiresExplanation && !hasText(explanation?.[language])) missing.push(fields[language].explanation);
    return missing;
  });
}

export function staticReviewAnswerIssues(record: ContestQuizQuestionRecord) {
  if (isContextQuestion(record)) return { invalidAnswer: false, emptyChoices: [] };
  const answer = record.answer as { type?: string; correct?: unknown; value?: unknown; choices?: Record<string, unknown> } | undefined;
  const choices = answer?.choices;
  const hasValue = (value: unknown): boolean =>
    hasText(value) || (typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean";
  const emptyChoices = Object.entries(choices ?? {})
    .filter(([, value]) => !hasValue(value)).map(([key]) => key);
  const correct = answer?.correct ?? answer?.value;
  const keys = Array.isArray(correct) ? correct : [labelledAnswers(correct) ? answerText(correct) : correct];
  const invalidAnswer = choices || answer?.type?.endsWith("choice")
    ? !choices || !keys.length || keys.some(key => typeof key !== "string" || !Object.hasOwn(choices, key))
    : !keys.length || keys.some(value => !hasValue(value));
  return { invalidAnswer, emptyChoices };
}
