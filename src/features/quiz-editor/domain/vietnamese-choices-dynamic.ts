import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { replaceExactStringLiteral } from "./dynamic-inline-edit.js";
import { resetDynamicCode } from "./dynamic-starter.js";
import { questionHasDynamicParams } from "./question-dynamics.js";
import { choicesOf, vietnameseChoicesOf } from "./vietnamese-choices.js";

const otherChoiceOption = /(\botherChoice:\s*)("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(?!\s*,\s*otherChoiceVi\b)/g;
const literalText = (literal: string) => literal.slice(1, -1).replace(/\\(["'\\])/g, "$1");

/** Adds the Vietnamese text next to each `otherChoice: 'None of the above'` of the answer helpers. */
export const withOtherChoiceVi = (source: string, vietnamese: Record<string, string>) =>
  source.replace(otherChoiceOption, (match, name: string, literal: string) => {
    const text = literalText(literal);
    return Object.hasOwn(vietnamese, text) ? `${name}${literal}, otherChoiceVi: ${JSON.stringify(vietnamese[text])}` : match;
  });

/**
 * The dynamic code for a question whose options got their Vietnamese text, as far as a script can write it. The caller checks that it
 * reproduces Static; options made from parameters still need the AI.
 */
export async function dynamicWithVietnameseChoices<T extends { paramsGeneratorTs: string; questionGeneratorTs: string; originParamsTs: string }>(
  dynamic: T, before: ContestQuizQuestionRecord, after: ContestQuizQuestionRecord,
): Promise<T> {
  if (!questionHasDynamicParams(dynamic as never)) {
    // The explanation is not part of the translation, so its code stays as it is.
    const { paramsGeneratorTs, questionGeneratorTs, originParamsTs } = await resetDynamicCode(after);
    return { ...dynamic, paramsGeneratorTs, questionGeneratorTs, originParamsTs };
  }
  const [old, choices, vietnamese] = [choicesOf(before.answer), choicesOf(after.answer), vietnameseChoicesOf(after.answer)];
  const byEnglish = Object.fromEntries(Object.entries(vietnamese).map(([label, text]) => [String(choices[label]), String(text)]));
  const edit = (source: string) => withOtherChoiceVi(Object.entries(choices).reduce((code, [label, text]) =>
    typeof text === "string" && typeof old[label] === "string" && old[label] !== text ? replaceExactStringLiteral(code, old[label], text).source : code, source), byEnglish);
  return { ...dynamic, paramsGeneratorTs: edit(dynamic.paramsGeneratorTs), questionGeneratorTs: edit(dynamic.questionGeneratorTs), originParamsTs: edit(dynamic.originParamsTs) };
}
