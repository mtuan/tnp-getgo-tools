import type { QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import type { ConversationImageAction } from "../domain/conversation-commands.js";
import { isBareOptionLabel, typedOptionLetter } from "../domain/option-picture-label.js";
import { RejectedProposalError } from "../domain/rejected-proposal.js";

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
      description: "Only choices with changed artwork, or whose printed text is missing. Use original option keys, or the printed letters when the question has no options yet, and preserve any genuine choice text.",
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
  locale?: unknown,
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
  let currentChoices = answer?.choices;
  if (extractingOptions && !currentChoices && result.choices.length) {
    // The options are only printed in a picture and the answer is their letter: the extracted options become its choices.
    const letter = typedOptionLetter(question.answer);
    const keys = result.choices.map(edit => edit?.key);
    if (!letter || keys.length < 2 || !keys.includes(letter) || [...keys].sort().some((key, index) => key !== String.fromCharCode(65 + index)))
      throw new Error(locale === "vi"
        ? "Câu hỏi này là câu tự điền và chưa có phương án, còn đáp án đã lưu không khớp với các phương án AI tìm thấy. Hãy đổi câu hỏi sang trắc nghiệm rồi chạy lại lệnh."
        : "This question has a typed answer and no options, and the saved answer does not match the options the AI found. Change it to multiple choice, then run the command again.");
    currentChoices = Object.fromEntries([...keys].sort().map(key => [key, ""]));
  }
  const refusedTexts: string[] = [];
  for (const edit of result.choices) {
    if (action === "combine-body" || !edit || typeof edit.key !== "string" || !currentChoices
      || !Object.hasOwn(currentChoices, edit.key) || edit.key === answer?.otherChoiceKey
      || Object.hasOwn(revision.choices, edit.key) || typeof edit.value !== "string"
      || !edit.value.trim() || artworkReferences(edit.value).length > 1
      || (!artworkReferences(edit.value).length && !extractingOptions))
      throw new Error("AI returned an invalid option image revision.");
    const original = currentChoices[edit.key];
    const oldText = typeof original === "string" && (assetReference.test(original) || original.startsWith("data:image/"))
      ? "" : withoutArtwork(original);
    const newText = assetReference.test(edit.value) ? "" : withoutArtwork(edit.value);
    const onlyLabel = isBareOptionLabel(oldText, edit.key);
    if (!artworkReferences(edit.value).length) {
      if (edit.value.trim() === String(original ?? "").trim()) continue;
      // The option's text was printed inside a picture. It may fill an option that has no content of its own yet;
      // replacing real text or a picture is left to a person ("Apply anyway").
      if (artworkReferences(original).length || (oldText && !onlyLabel)
        || (typeof original === "string" && original.startsWith("data:image/"))) refusedTexts.push(edit.key);
      revision.choices[edit.key] = edit.value.trim();
      continue;
    }
    if (oldText !== newText && !(extractingOptions && onlyLabel && !newText)) {
      collectArtwork(edit.value);
      continue;
    }
    revision.choices[edit.key] = newText ? edit.value : artworkReferences(edit.value)[0];
  }

  const parsed = (): StaticQuestionAnswerResult => ({ aiResponse: String(result.aiResponse).trim(), imageRevision: revision,
    ...(availableImages.size ? { availableImages: [...availableImages.values()] } : {}),
    correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model });
  // Kept with the job, so a person can still apply it.
  const refused = (reason: string) => new RejectedProposalError(reason, { reasons: [reason], result: parsed() });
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
    if (!availableImages.size) throw refused(invalidCombination
      ? locale === "vi" ? "AI không trả về đúng một hình ghép cho đề." : "AI did not return exactly one combined question image."
      : locale === "vi" ? "AI thêm hoặc bớt hình khi làm sạch hình." : "AI added or removed a figure during image cleanup.");
    for (const reference of revision.body ?? []) collectArtwork(reference);
    collectArtwork(inlineText.en);
    collectArtwork(inlineText.vi);
    delete revision.body;
    delete inlineText.en;
    delete inlineText.vi;
  }
  if (extractingOptions && Object.keys(revision.choices).length) {
    const finalChoices = { ...currentChoices, ...revision.choices };
    const optionAssets = Object.values(finalChoices).flatMap(artworkReferences).map(imageAssetPath);
    if (new Set(optionAssets).size !== optionAssets.length || optionAssets.some(asset => bodyAssets.has(asset)))
      throw new Error("AI reused artwork across answer options or the question body.");
  }
  if (refusedTexts.length) {
    const keys = refusedTexts.join(", ");
    const reason = locale === "vi" ? `AI đổi nội dung đang có của phương án ${keys} thành chữ khác.`
      : `The AI replaced the existing content of option ${keys} with other text.`;
    throw refused(reason);
  }
  return parsed();
}
