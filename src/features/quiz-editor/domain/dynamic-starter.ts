import { QuizTsService, createDynamicQuestionBuildService } from "@tnp/getgo-logics/authoring";
import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { staticAnswerType } from "./answer-types.js";
import { DEFAULT_EXPLANATION_GENERATOR_TS, formatQuestionCode } from "./question-dynamics.js";
import { normalizeOtherChoiceAnswer } from "./question-other-choice.js";

const starter = createDynamicQuestionBuildService({
  createBuilder: () => {
    throw new Error("The starter does not execute question code.");
  },
  serialize: <T>(value: T) => value,
  deserialize: <T>(value: T) => value,
  hash: async source => source,
});

/** The code fields of a dynamic version without parameters that shows this question. */
export function dynamicStarterFields(question: Record<string, unknown>) {
  const joined = (text: unknown) => Array.isArray(text) ? text.join("\n") : String(text ?? "");
  const fields = QuizTsService.extractTemplateSourceFields(starter.createStarterSource({
    ...question,
    answer: question.answer && typeof question.answer === "object" ? question.answer : { type: "input", correct: "" },
    text_en: joined(question.text_en),
    ...(question.text_vn !== undefined ? { text_vn: joined(question.text_vn) } : {}),
  } as never));
  return {
    paramsGeneratorTs: fields.paramsGeneratorTs,
    questionGeneratorTs: fields.questionGeneratorTs,
    originParamsTs: fields.originParamsTs ?? "{}",
    explanationGeneratorTs: fields.explanationGeneratorTs ?? DEFAULT_EXPLANATION_GENERATOR_TS,
  };
}

/** A static question as learners see it: normalized text and a known answer type. */
export function normalizedStaticQuestion(record: ContestQuizQuestionRecord) {
  const normalize = (text: unknown) => typeof text === "string" ? normalizeQuestionText(text) : text;
  const source = record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? normalizeOtherChoiceAnswer(record.answer as Record<string, unknown> & { choices?: Record<string, unknown> })
    : { type: "input", correct: "" };
  const choices = (source as { choices?: Record<string, unknown> }).choices;
  return {
    ...record,
    text_en: normalize(record.text_en),
    text_vn: normalize(record.text_vn),
    answer: { ...source, type: staticAnswerType((source as { type?: unknown }).type as string, Boolean(choices && Object.keys(choices).length)) },
  };
}

/** Rebuilds the dynamic code from the static question, dropping any code it had. */
export async function resetDynamicCode(record: ContestQuizQuestionRecord) {
  const { advancedDynamic: _code, ...question } = record;
  const { advancedDynamic } = await formatQuestionCode({
    ...question,
    advancedDynamic: dynamicStarterFields(normalizedStaticQuestion(question as ContestQuizQuestionRecord)),
  } as ContestQuizQuestionRecord);
  const { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs } = advancedDynamic!;
  return { paramsGeneratorTs, questionGeneratorTs, originParamsTs, explanationGeneratorTs: explanationGeneratorTs ?? DEFAULT_EXPLANATION_GENERATOR_TS };
}
