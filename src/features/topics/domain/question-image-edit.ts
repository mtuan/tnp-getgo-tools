import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

export type EditableImageTarget =
  | { kind: "question"; index: number }
  | { kind: "explanation"; index: number }
  | { kind: "choice"; label: string }
  | { kind: "inline"; reference: string };

function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function imageReferenceAt(question: ContestQuizQuestionRecord, target: EditableImageTarget): unknown {
  if (target.kind === "inline") return target.reference;
  if (target.kind === "question") return listOf(question.image_datas)[target.index];
  if (target.kind === "explanation") return listOf(objectOf(question.explanation).images)[target.index];
  return objectOf(objectOf(question.answer).choices)[target.label];
}

/** Rewrites one image's reference, together with the same image where it is placed inside the text. */
export function withImageReferenceChanged(
  question: ContestQuizQuestionRecord,
  target: EditableImageTarget,
  change: (reference: string) => string,
): ContestQuizQuestionRecord {
  const reference = imageReferenceAt(question, target);
  if (typeof reference !== "string" || !reference.startsWith("asset:")) return question;
  const answer = objectOf(question.answer);
  const choices = objectOf(answer.choices);
  if (target.kind === "choice")
    return { ...question, answer: { ...answer, choices: { ...choices, [target.label]: change(reference) } } };

  const asset = imageAssetPath(reference);
  const changeInline = (value: unknown) => {
    if (typeof value !== "string") return value;
    let text = value;
    for (const inline of new Set(inlineImageAssetReferences(text)))
      if (imageAssetPath(inline) === asset) text = text.replaceAll(`(${inline})`, `(${change(inline)})`);
    return text;
  };
  const next = { ...question, text_en: changeInline(question.text_en), text_vn: changeInline(question.text_vn) } as ContestQuizQuestionRecord;
  if (target.kind === "question")
    return { ...next, image_datas: listOf(question.image_datas).map((item, index) => index === target.index ? change(reference) : item) } as ContestQuizQuestionRecord;

  const explanation = objectOf(question.explanation);
  const en = changeInline(explanation.en);
  const vi = changeInline(explanation.vi);
  if (target.kind === "explanation" || en !== explanation.en || vi !== explanation.vi)
    next.explanation = { ...explanation, en, vi, ...(target.kind === "explanation"
      ? { images: listOf(explanation.images).map((item, index) => index === target.index ? change(reference) : item) } : {}) };
  if (target.kind === "inline") {
    const changed = Object.fromEntries(Object.entries(choices).map(([label, value]) => [label, changeInline(value)]));
    if (Object.keys(choices).some(label => changed[label] !== choices[label])) next.answer = { ...answer, choices: changed };
  }
  return next;
}
