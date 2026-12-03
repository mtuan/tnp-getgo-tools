import type { QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import type { ConversationImageAction } from "../domain/conversation-commands.js";

const nullableString = { type: ["string", "null"] };
export const conversationImageSchema = {
  type: "object",
  additionalProperties: false,
  required: ["aiResponse", "bodyImages", "textEn", "textVi", "choices"],
  properties: {
    aiResponse: { type: "string", description: "Report the proposed image changes, or explain why no change could be made." },
    bodyImages: {
      type: ["array", "null"],
      items: { type: "string" },
      description: "Full replacement set of body asset references. Null preserves the current set. An empty array removes standalone body images.",
    },
    textEn: { ...nullableString, description: "Original English question with only inline artwork added, updated, or removed. Null preserves it." },
    textVi: { ...nullableString, description: "Original Vietnamese question with only inline artwork added, updated, or removed. Null preserves it." },
    choices: {
      type: "array",
      description: "Only choices with changed artwork. Use original option keys and preserve any genuine choice text.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "value"],
        properties: { key: { type: "string" }, value: { type: "string" } },
      },
    },
  },
};

const assetReference = /^asset:[^\s)]+$/;
const withoutArtwork = (value: unknown) => String(value ?? "")
  .replace(/!\[[^\]\r\n]*\]\(asset:[^\s)]+\)/g, "")
  .replace(/\s+/g, " ")
  .replace(/\s+([,.;:!?])/g, "$1")
  .trim();
const artworkReferences = (value: unknown) => typeof value !== "string" ? [] : assetReference.test(value)
  ? [value] : inlineImageAssetReferences(value);

export function parseConversationImageRevision(
  question: QuizQuestionRecord,
  action: ConversationImageAction,
  response: unknown,
  model: string,
): StaticQuestionAnswerResult {
  const result = response as {
    aiResponse?: unknown;
    bodyImages?: unknown;
    textEn?: unknown;
    textVi?: unknown;
    choices?: Array<{ key?: unknown; value?: unknown }>;
  } | null;
  if (!result || typeof result.aiResponse !== "string" || !result.aiResponse.trim() || !Array.isArray(result.choices))
    throw new Error("AI returned an incomplete image revision.");

  const inlineText: { en?: string; vi?: string } = {};
  const revision: NonNullable<StaticQuestionAnswerResult["imageRevision"]> = { imageOnly: true, choices: {}, inlineText };
  const availableImages = new Map<string, string>();
  const collectArtwork = (value: unknown) => {
    for (const reference of artworkReferences(value)) availableImages.set(imageAssetPath(reference), reference);
  };
  if (result.bodyImages !== null) {
    if (!Array.isArray(result.bodyImages) || result.bodyImages.some(value => typeof value !== "string" || !assetReference.test(value)))
      throw new Error("AI returned invalid body image references.");
    revision.body = result.bodyImages;
  }
  for (const [language, original, updated] of [
    ["en", question.text_en, result.textEn],
    ["vi", question.text_vn, result.textVi],
  ] as const) {
    if (updated === null || updated === original) continue;
    if (typeof updated !== "string" || withoutArtwork(updated) !== withoutArtwork(original)) {
      collectArtwork(updated);
      continue;
    }
    inlineText[language] = updated;
  }

  const answer = question.answer as { choices?: Record<string, unknown>; otherChoiceKey?: string } | undefined;
  const extractingOptions = action === "split-choices" || action === "re-extract";
  for (const edit of result.choices) {
    if (action === "combine-body" || !edit || typeof edit.key !== "string" || !answer?.choices
      || !Object.hasOwn(answer.choices, edit.key) || edit.key === answer.otherChoiceKey
      || Object.hasOwn(revision.choices, edit.key) || typeof edit.value !== "string"
      || artworkReferences(edit.value).length !== 1)
      throw new Error("AI returned an invalid option image revision.");
    const original = answer.choices[edit.key];
    const oldText = typeof original === "string" && (assetReference.test(original) || original.startsWith("data:image/"))
      ? "" : withoutArtwork(original);
    const newText = assetReference.test(edit.value) ? "" : withoutArtwork(edit.value);
    if (oldText !== newText && !(extractingOptions && oldText.replace(/[().]/g, "") === edit.key && !newText)) {
      collectArtwork(edit.value);
      continue;
    }
    revision.choices[edit.key] = newText ? edit.value : artworkReferences(edit.value)[0];
  }

  const bodyChanged = revision.body !== undefined || Object.keys(inlineText).length > 0;
  const originalBody = Array.isArray(question.image_datas) ? question.image_datas : [];
  const body = revision.body ?? originalBody;
  const bodyReferences = body.flatMap(artworkReferences);
  const enReferences = artworkReferences(inlineText.en ?? question.text_en);
  const viReferences = artworkReferences(inlineText.vi ?? question.text_vn);
  const bodyAssets = new Set([...bodyReferences, ...enReferences, ...viReferences].map(imageAssetPath));
  const invalidCombination = action === "combine-body" && bodyChanged && (bodyAssets.size !== 1
    || [bodyReferences, enReferences, viReferences].some(references => references.length > 1));
  const invalidCleanup = action === "clean" && (body.length !== originalBody.length
    || enReferences.length !== artworkReferences(question.text_en).length
    || viReferences.length !== artworkReferences(question.text_vn).length);
  if (invalidCombination || invalidCleanup) {
    if (!availableImages.size) throw new Error(invalidCombination
      ? "AI did not return exactly one combined question image."
      : "AI added or removed a figure during image cleanup.");
    for (const reference of revision.body ?? []) collectArtwork(reference);
    collectArtwork(inlineText.en);
    collectArtwork(inlineText.vi);
    delete revision.body;
    delete inlineText.en;
    delete inlineText.vi;
  }
  if (extractingOptions && Object.keys(revision.choices).length) {
    const finalChoices = { ...answer?.choices, ...revision.choices };
    const optionAssets = Object.values(finalChoices).flatMap(artworkReferences).map(imageAssetPath);
    if (new Set(optionAssets).size !== optionAssets.length || optionAssets.some(asset => bodyAssets.has(asset)))
      throw new Error("AI reused artwork across answer options or the question body.");
  }
  return { aiResponse: result.aiResponse.trim(), imageRevision: revision,
    ...(availableImages.size ? { availableImages: [...availableImages.values()] } : {}),
    correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model };
}
