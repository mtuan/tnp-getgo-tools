import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { isItemAnswer, normalizedTimeAnswer } from "@tnp/getgo-logics/domain";
import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";
import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { typedOptionLetter } from "../../ai/domain/option-picture-label.js";
import { correctChoiceKeys } from "./choice-keys.js";
import { orderValuesFromText } from "./order-answer-text.js";
import { vietnameseChoicesOf, withCleanVietnameseChoices } from "./vietnamese-choices.js";
import { applyStaticLatexEdits, withChoiceType } from "./static-latex-fields.js";
import { isContextQuestion } from "../../topics/domain/shared-context.js";

const hasImage = (choices: Record<string, unknown>) => Object.values(choices).some(value => typeof value === "string"
  && (/^\s*(?:asset:|data:image\/)/.test(value) || inlineImageAssetReferences(value).length > 0));

export function applyAiAnswer(record: ContestQuizQuestionRecord, result: StaticQuestionAnswerResult): ContestQuizQuestionRecord {
  if (result.latexImages) {
    const { latexImages, ...rest } = result;
    const next = applyAiAnswer(record, rest);
    return { ...next, ...(latexImages.body ? { image_datas: latexImages.body } : {}),
      reviewStages: { static: false, dynamic: Boolean(next.reviewStages?.dynamic) } };
  }
  if (result.latexRevision) return applyStaticLatexEdits(record, result.latexRevision);
  if (result.tableRevision) {
    const { en, vi } = result.tableRevision;
    return { ...record, ...(en === undefined ? {} : { text_en: en }), ...(vi === undefined ? {} : { text_vn: vi }) };
  }
  if (isContextQuestion(record) && (!result.imageRevision?.imageOnly || Object.keys(result.imageRevision.choices).length))
    throw new Error("Only body artwork can be updated by AI on a context passage.");
  if (result.imageRevision) {
    const { body, choices: replacements, imageOnly, inlineText } = result.imageRevision;
    const answer = record.answer as Record<string, unknown> | undefined;
    const choices = answer?.choices as Record<string, unknown> | undefined;
    // A typed "C" becomes multiple choice once the options it refers to were extracted from their picture.
    const letter = typedOptionLetter(answer);
    const oldBody = Array.isArray(record.image_datas) ? record.image_datas : [];
    const updateInline = (value: unknown) => {
      if (typeof value !== "string" || !body || body.length !== oldBody.length) return value;
      return inlineImageAssetReferences(value).reduce((text, reference) => {
        const index = oldBody.findIndex(item => typeof item === "string" && imageAssetPath(item) === imageAssetPath(reference));
        return index < 0 ? text : text.replaceAll(`(${reference})`, `(${body[index]})`);
      }, value);
    };
    const updated = {
      ...record,
      ...(body === undefined ? {} : { image_datas: body }),
      ...(inlineText
        ? { ...(inlineText.en === undefined ? {} : { text_en: inlineText.en }), ...(inlineText.vi === undefined ? {} : { text_vn: inlineText.vi }) }
        : body === undefined ? {} : { text_en: updateInline(record.text_en), text_vn: updateInline(record.text_vn) }),
      ...(Object.keys(replacements).length ? { answer: { ...(letter ? { correct: letter } : answer), type: hasImage({ ...choices, ...replacements }) ? "image_choice" : "text_choice", choices: { ...choices, ...replacements } } } : {}),
    };
    return imageOnly ? updated : applyAiAnswer(updated, { ...result, imageRevision: undefined });
  }
  const answer = record.answer && typeof record.answer === "object" && !Array.isArray(record.answer)
    ? record.answer as Record<string, unknown>
    : null;
  if (!answer) throw new Error("This question does not have an editable answer field.");
  const choices = answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices)
    ? answer.choices as Record<string, unknown>
    : null;
  if (result.answerImage && choices) throw new Error("A question with choices can't have a picture as its answer.");
  const image = !choices && (result.answerImage || answer.type === "image");
  let correct: unknown;
  if (image) {
    // The AI also describes the picture in words. Those never replace the picture itself.
    correct = result.answerImage || answer.correct;
  } else if (choices) {
    const keys = correctChoiceKeys(answer, result.correctChoice);
    if (keys === undefined)
      throw new Error(`AI returned choice “${result.correctChoice || result.correctValue}”, which is not one of the existing choices.`);
    correct = keys;
  } else if (isItemAnswer(answer)) {
    correct = orderValuesFromText(answer, result.correctValue);
    if (!correct) throw new Error(`AI returned “${result.correctValue}”, which is not made of the question's items.`);
  } else {
    const current = answer.correct;
    const numeric = typeof current === "number" || (result.revision && answer.inputType === "number" && Number.isFinite(Number(result.correctValue)));
    correct = numeric && result.correctValue.trim() !== ""
      ? Number(result.correctValue)
      : answer.inputType === "time" ? normalizedTimeAnswer(result.correctValue) : result.correctValue;
    if (numeric && !Number.isFinite(correct))
      throw new Error(`AI returned “${result.correctValue}”, which is not a valid number.`);
  }
  if (result.answerOnly) return { ...record, answer: { ...answer, correct } };
  const currentExplanation = record.explanation && typeof record.explanation === "object" && !Array.isArray(record.explanation)
    ? record.explanation as Record<string, unknown>
    : {};
  const revision = result.revision;
  const updatedChoices = choices && revision ? { ...choices } : undefined;
  for (const choice of revision?.choices ?? []) {
    const original = updatedChoices && Object.hasOwn(updatedChoices, choice.key) ? updatedChoices[choice.key] : undefined;
    const value = choice.value.trim();
    if (!updatedChoices || !Object.hasOwn(updatedChoices, choice.key) || !value)
      throw new Error(`AI returned an invalid edit for choice “${choice.key}”.`);
    if (typeof original === "string") {
      updatedChoices[choice.key] = value;
    } else if (typeof original === "number" && Number.isFinite(Number(value))) {
      updatedChoices[choice.key] = Number(value);
    } else {
      throw new Error(`AI returned an invalid edit for choice “${choice.key}”.`);
    }
  }
  // An option with new English words keeps its Vietnamese text only when the AI gave one that goes with it.
  const vietnamese = Object.fromEntries((revision?.choicesVi ?? []).filter(choice => choice.value.trim() && choices && Object.hasOwn(choices, choice.key))
    .map(choice => [choice.key, choice.value.trim()]));
  const keptVietnamese = Object.fromEntries(Object.entries(vietnameseChoicesOf(answer))
    .filter(([key]) => !updatedChoices || updatedChoices[key] === choices?.[key]));
  const revisedAnswer: Record<string, unknown> = image ? { type: "image", correct } : withChoiceType({ ...answer, ...(updatedChoices ? { choices: updatedChoices, choices_vn: { ...keptVietnamese, ...vietnamese } } : {}), correct });
  if (revision && !choices && !image) {
    if (revision.unit.trim()) Object.assign(revisedAnswer, { unit: revision.unit.trim() });
    else Reflect.deleteProperty(revisedAnswer, "unit");
  }
  return {
    ...record,
    ...(Array.isArray(revision?.bodyImages) ? { image_datas: revision.bodyImages } : {}),
    ...(revision ? { text_en: normalizeQuestionText(revision.textEn.trim()), text_vn: normalizeQuestionText(revision.textVi.trim()) } : {}),
    answer: withCleanVietnameseChoices(revisedAnswer),
    explanation: { ...currentExplanation, en: result.explanation.en, vi: result.explanation.vi },
  };
}
