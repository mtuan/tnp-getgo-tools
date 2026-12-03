export type ConversationImageAction = "combine-body" | "split-choices" | "clean" | "re-extract";

type ConversationCommand = {
  name: string;
  description: { en: string; vi: string };
  instruction: string;
  imageAction?: ConversationImageAction;
};

export const conversationCommands: readonly ConversationCommand[] = [{
  name: "/missing-image",
  description: {
    en: "Find and extract missing artwork from the source PDF",
    vi: "Tìm và trích xuất hình còn thiếu từ PDF gốc",
  },
  instruction: "Compare this question's body, every choice, and explanation images against its original source PDF. Identify missing figures, clipped details, and omitted bitmap or vector layers. Extract or render complete source artwork, register the actual assets with provenance and PDF display dimensions, and return all required changes through bodyImages and choice revisions. Preserve unaffected wording, answers, and existing valid artwork. Use Markdown inline images for mixed text/image choices. Never use placeholders or ask the user to extract artwork. If nothing is missing, report that clearly and preserve the question. Treat any text following the command as additional guidance.",
}, {
  name: "/combine-question-image",
  description: {
    en: "Extract the question artwork as one image",
    vi: "Trích xuất toàn bộ hình trong đề thành một ảnh",
  },
  imageAction: "combine-body",
  instruction: "Extract all artwork belonging to the question body as exactly one source-faithful image. Keep the relative positions, spacing, and all diagram labels. Use a tight union of the verified source artwork; if unrelated content intervenes, compose the artwork layers on a shared canvas at their original positions. Exclude the question number, prose, and answer options. Replace the old body figures instead of appending another copy. If the artwork is embedded in the question text, update the inline references so the combined figure appears only once per language. Leave choices untouched.",
}, {
  name: "/extract-option-images",
  description: {
    en: "Extract each illustrated option separately, without its letter",
    vi: "Trích xuất riêng từng hình của phương án, bỏ ký hiệu A, B, C…",
  },
  imageAction: "split-choices",
  instruction: "Inspect the source layout and extract one tight image per illustrated answer option. Map each image to its original letter, even with multi-row or multi-column options. Exclude the printed choice markers such as (A), B., C, and any other option's artwork. Preserve labels that are part of the diagram. Use a bare asset reference for an image-only option and Markdown inline artwork for mixed text/image options, retaining their text. Leave text-only choices and catch-all choices intact. Where a combined choice sheet is currently displayed, remove or replace it in the body or choices so it no longer appears; retain all genuine question-body artwork. Do not report success if any illustrated option is missing or shares the combined asset.",
}, {
  name: "/re-extract-images",
  description: {
    en: "Re-extract all question and option artwork from the source PDF",
    vi: "Trích xuất lại toàn bộ hình trong đề và các phương án từ PDF gốc",
  },
  imageAction: "re-extract",
  instruction: "Re-extract all artwork for this question and its answer options from the original source PDF, including figures that are missing, clipped, or already displayed. Verify each existing figure against the source; reuse its asset only when it is already an exact, complete extraction. Keep each logical body figure intact, combining its source layers, and retain its original order and inline position where applicable. Extract one tight image per illustrated option and map it to its original letter. Exclude printed option markers, unrelated text, and stray marks while retaining labels that belong to the artwork. Remove obsolete or combined option sheets from the draft and retain text-only and catch-all choices. Preserve all wording, answers, and explanations. If any artwork cannot be matched reliably, preserve it and identify it in the reply.",
}, {
  name: "/clean-image",
  description: {
    en: "Remove stray marks from artwork. Add a location if needed",
    vi: "Xóa nét thừa trong hình. Có thể ghi thêm vị trí cần làm sạch",
  },
  imageAction: "clean",
  instruction: "Remove stray marks left over from extraction in the question or option artwork. Text after the command specifies the location or target (for example, at the bottom or at the sides); follow that guidance. Without a location, inspect the lower-left corner first, then other image edges for clear remnants. Check the source to distinguish stray marks from meaningful labels, symbols, outlines and artwork. Re-extract with tighter verified bounds or omit unrelated layers; for scanned art, remove just the confirmed stray region if tighter cropping would cut real artwork. Do not redraw, translate, or remove meaningful content. Replace only affected references, and do not overwrite originals.",
}];

export function findConversationCommand(message: string): ConversationCommand | undefined {
  const token = message.trim().split(/\s/, 1)[0];
  return conversationCommands.find(command => command.name === token);
}
