import type { DynamicQuestionProposalResult } from "../../../shared/domain/models.js";

type DynamicSourceFields = Pick<DynamicQuestionProposalResult["proposal"],
  "paramsGeneratorTs" | "questionGeneratorTs" | "originParamsTs" | "explanationGeneratorTs">;

const RANDOM_NAME_CATEGORIES = new Set(["girl", "boy", "female", "male"]);
const ONE_ARGUMENT_LITERAL_NAME = /\bQB\.i18n\.name\(\s*(['"])([^'"\r\n]*)\1\s*\)/g;
const POSITIONAL_DISTRACTOR_LIST = /\bQB\.answer\.choice\(\s*[^,\r\n]+\s*,\s*(?:distractors?|\[\s*(?:(?:distractor[\w$]*|[A-Za-z_$][\w$]*distractor[\w$]*)\s*,?\s*)+\])\s*\)/gi;
const INLINE_SENTENCE_BREAK = /[A-Za-z][ \t]*\r?\n[ \t]*(\$\{[^}\r\n]+\})([^\r\n]*)/g;
const STANDALONE_UNIT = /^(?:cm|mm|m|km|g|kg|ml|l|°|%)[.!?]?`?,?$/i;

function wrappedProseBreaks(source: string): string[] {
  const findings: string[] = [];
  for (const template of source.matchAll(/QB\.fmt`([\s\S]*?)`/g)) {
    const lines = template[1].split(/\r?\n/).map(line => line.trim());
    for (let index = 0; index < lines.length - 1; index += 1) {
      const current = lines[index]!;
      const next = lines[index + 1]!;
      if (current.length >= 80 && /,$/.test(current) && /^[a-zà-ỹ]/iu.test(next)) {
        findings.push(`${current.slice(-40)} ⏎ ${next.slice(0, 40)}`);
      }
    }
  }
  return findings;
}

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
    for (const match of source.matchAll(INLINE_SENTENCE_BREAK)) {
      const continuation = match[2].trim();
      if (!continuation || STANDALONE_UNIT.test(continuation)) continue;
      diagnostics.push(
        `${section}: a sentence is split by a source newline before ${match[1]}. `
        + "Keep ordinary prose on one line; reserve rendered line breaks for intentional paragraphs, lists, formulas, or diagrams.",
      );
    }
    for (const finding of wrappedProseBreaks(source)) {
      diagnostics.push(
        `${section}: ordinary prose is line-wrapped in the middle of a sentence (${finding}). `
        + "Keep the sentence on one source line; rendered newlines are content, not source-code wrapping.",
      );
    }
  }
  return diagnostics;
}
