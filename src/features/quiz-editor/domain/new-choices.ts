import type { StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";

const isPicture = (value: string) => /^\s*(?:asset:|data:image\/)/.test(value) || inlineImageAssetReferences(value).length > 0;

/**
 * The multiple-choice answer that replaces a typed or drawn one, when the person asked the AI for options. Nothing of the
 * old answer is kept: its unit, input type and accepted values belong to typing. The correct letter is set by the caller.
 */
export function newChoiceAnswer(result: StaticQuestionAnswerResult): Record<string, unknown> {
  const options = (result.revision?.choices ?? []).map(({ key, value }) => ({ key: key.trim(), value: value.trim() }));
  if (options.length < 2) throw new Error("AI returned fewer than two options for the new multiple-choice answer.");
  if (options.some(({ key }, index) => key !== String.fromCharCode(65 + index)))
    throw new Error("AI returned new options that are not lettered A, B, C in order.");
  if (options.some(({ value }) => !value) || new Set(options.map(({ value }) => value)).size !== options.length)
    throw new Error("AI returned new options that are empty or the same.");
  return {
    type: options.some(({ value }) => isPicture(value)) ? "image_choice" : "text_choice",
    choices: Object.fromEntries(options.map(({ key, value }) => [key, value])),
  };
}
