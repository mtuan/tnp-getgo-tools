import type { DynamicQuestionProposalResult } from "../../../shared/domain/models.js";

type DynamicSourceFields = Pick<DynamicQuestionProposalResult["proposal"],
  "paramsGeneratorTs" | "questionGeneratorTs" | "originParamsTs" | "explanationGeneratorTs">;

const RANDOM_NAME_CATEGORIES = new Set(["girl", "boy", "female", "male"]);
const ONE_ARGUMENT_LITERAL_NAME = /\bQB\.i18n\.name\(\s*(['"])([^'"\r\n]*)\1\s*\)/g;
const POSITIONAL_DISTRACTOR_LIST = /\bQB\.answer\.choice\(\s*[^,\r\n]+\s*,\s*(?:distractors?|\[\s*(?:(?:distractor[\w$]*|[A-Za-z_$][\w$]*distractor[\w$]*)\s*,?\s*)+\])\s*\)/gi;

export function validateDynamicProposalSource(
  proposal: DynamicSourceFields,
): string[] {
  const diagnostics: string[] = [];
  for (const [section, source] of Object.entries({
    paramsGeneratorTs: proposal.paramsGeneratorTs,
    questionGeneratorTs: proposal.questionGeneratorTs,
    originParamsTs: proposal.originParamsTs,
    explanationGeneratorTs: proposal.explanationGeneratorTs,
  })) {
    for (const match of source.matchAll(ONE_ARGUMENT_LITERAL_NAME)) {
      const value = match[2];
      if (RANDOM_NAME_CATEGORIES.has(value)) continue;
      diagnostics.push(
        `${section}: QB.i18n.name(${JSON.stringify(value)}) treats the literal as a gender category. `
        + `Use QB.i18n.name(${JSON.stringify(value)}, ${JSON.stringify(value)}) when both locales display the same original name, `
        + "or pass explicit English and Vietnamese names as two arguments.",
      );
    }
    for (const match of source.matchAll(POSITIONAL_DISTRACTOR_LIST)) {
      diagnostics.push(
        `${section}: ${match[0]} passes a distractor-only list as the complete positional choice list. `
        + "Use QB.answer.choice(correct, { distractors }) or QB.answer.choice(correct, { distractors: [distractor] }). "
        + "The positional array overload is only for a complete choice set that already includes the correct value exactly once.",
      );
    }
  }
  return diagnostics;
}
