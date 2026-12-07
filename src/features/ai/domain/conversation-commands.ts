export type ConversationImageAction = "combine-body" | "split-choices" | "clean" | "re-extract";

export type ConversationCommand = {
  name: string;
  description: { en: string; vi: string };
  instruction: string;
  imageAction?: ConversationImageAction;
};

export const clearConversationCommand: ConversationCommand = {
  name: "/clear",
  description: { en: "Clear this conversation", vi: "Xóa cuộc trò chuyện này" },
  instruction: "",
};

export function clearsConversation(message: string): boolean {
  return message.trim() === clearConversationCommand.name;
}

export const fixStaticQuestionCommand: ConversationCommand = {
  name: "/fix-static",
  description: {
    en: "Fix the static question from your comment, including its answer and solution",
    vi: "Sửa câu hỏi tĩnh theo nhận xét, gồm cả đáp án và lời giải",
  },
  instruction: "Repair the static question according to the user's text after this command. Treat the complete static record as one coherent question: English and Vietnamese wording, body images, every choice, the correct choice or free-response value, unit, and both explanations must describe and solve the same final problem. Re-solve the final revised question before returning it. If the reported defect affects the answer, choices, values, or solution, update every dependent field rather than making a partial wording edit. Whenever the correct answer changes, always return non-empty set patches for every supported explanation locale and update each conclusion to the new answer, even if the existing reasoning initially appears generic. Preserve only content that remains correct and relevant. Return a complete internally consistent revision while leaving unrelated metadata and valid artwork unchanged. Do not modify the dynamic generator unless the user explicitly requests dynamic changes too.",
};

export const conversationCommands: readonly ConversationCommand[] = [{
  name: "/set-answer",
  description: {
    en: "Set the correct choice by letter, e.g. /set-answer C",
    vi: "Đặt phương án đúng theo chữ cái, ví dụ /set-answer C",
  },
  instruction: "",
}, fixStaticQuestionCommand, {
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

export function staticRevisionInstruction(message: string): string {
  return [findConversationCommand(message)?.instruction, message].filter(Boolean).join("\n\n");
}

export const dynamicReviewCommands = [{
  name: "/reset",
  description: { en: "Reset dynamic code from the Static tab", vi: "Đặt lại mã động từ thẻ Tĩnh" },
  action: "reset",
}, {
  name: "/verify",
  description: { en: "Verify the dynamic question", vi: "Xác minh câu hỏi động" },
  action: "verify",
}, {
  name: "/ok",
  description: { en: "Verify the dynamic question", vi: "Xác minh câu hỏi động" },
  action: "verify",
}] as const;

type DynamicConversationCommand = ConversationCommand & { regenerate?: true };

export const dynamicConversationCommands: readonly DynamicConversationCommand[] = [fixStaticQuestionCommand, {
  name: "/match-static-content",
  description: {
    en: "Match the Static tab’s English and Vietnamese rendering",
    vi: "Khớp cách hiển thị tiếng Anh và tiếng Việt trong thẻ Tĩnh",
  },
  instruction: "Edit the dynamic question generator so its original-parameter preview renders the English and Vietnamese question content exactly as the supplied static question does. Preserve each language's wording, punctuation, line breaks and Markdown list boundaries, emphasis, inline math, inline image placement, and image reference properties. Preserve existing parameter substitutions for generated variants while keeping the same presentation. Do not edit choices, the answer, or explanations for this request.",
}, {
  name: "/update-explanation",
  description: {
    en: "Update only the dynamic explanation",
    vi: "Chỉ cập nhật lời giải động",
  },
  instruction: "Edit only explanationGeneratorTs. Treat paramsGeneratorTs, questionGeneratorTs, originParamsTs, the generated question logic, and the generated answer as already correct and immutable. Do not return changes for any other code field and do not modify the Static question. Rewrite the explanation in every supported language so it clearly derives the existing generated answer from the existing parameters for every possible variant. Preserve parameter names and use the same formulas, branches, units, and answer meaning already implemented by the question generator. Use QB.fmt for generated prose and documented QB.maths helpers for displayed calculations. Keep English and Vietnamese reasoning equivalent. When prose follows a Markdown list, insert exactly one empty line after the final list item. Treat text after the command as additional explanation guidance only.",
}, {
  name: "/dynamic-options",
  description: {
    en: "Make options dynamic while keeping the count and other choice",
    vi: "Tạo phương án động, giữ số lượng và phương án khác",
  },
  instruction: "Edit only the answer choices in the existing questionGeneratorTs. Keep the question body in both languages, artwork, image properties, and explanations exactly as they are for the same parameters. Keep paramsGeneratorTs and originParamsTs unchanged. Never make values shown in artwork vary, or introduce new question parameters. Generate new distinct distractor values using the existing inputs or randomness confined to the options. A shuffle of the existing option values does not satisfy this request. Retain the correct answer value and update its key if it moves. Reproduce the static choices in their original order and with their original labels in the original-parameter preview. Every variant must keep the static option count and other-choice status. Preserve the catch-all wording and corresponding otherChoiceKey when present, even if it is the correct answer.",
}, {
  name: "/regenerate-from-static",
  description: {
    en: "Regenerate the entire dynamic question from the Static tab",
    vi: "Tạo lại toàn bộ câu hỏi động từ thẻ Tĩnh",
  },
  instruction: "Generate a complete new dynamic implementation using the supplied static question as the source of truth. Rebuild the parameters, question, answer choices or free-response answer, and explanations from scratch. The original parameters must reproduce the static English and Vietnamese content, artwork, option order and count, other-choice status, and correct answer. Generated variants must remain solvable and have consistent answers and explanations. Treat text after the command as additional guidance.",
  regenerate: true,
}, {
  name: "/use-reviewed-reference",
  description: {
    en: "Reuse reviewed calculation logic, preserve Static output",
    vi: "Dùng logic đã duyệt, giữ nguyên nội dung Tĩnh",
  },
  instruction: "Find a mathematically compatible reviewed question among reviewedQuestionReferences from sibling quizzes, comparing mathematical structure, response contract, and image constraints. Reuse only its computational dynamic logic: parameter shape and generation, random bounds, constraints, formulas, branches, helper calls, answer derivation, distractor derivation, and explanation calculations with the same parameter bindings. The current Static question is the immutable source of truth for all rendered output. Its original-parameter preview must reproduce the current Static question exactly: question_no, category, English and Vietnamese prompt wording, punctuation, Markdown layout, assets and asset properties, choice count, choice values and order, answer key, unit, other-choice behavior, and English and Vietnamese explanation wording. Do not copy the reference question's literal prompt, assets, choice presentation, answer key, or explanation prose. Adapt only the rendering layer and originParamsTs to the current Static content while keeping reused calculations in the same semantic roles. Generated variants may substitute the reused parameters into the current question's wording, but must preserve its meaning and presentation structure. Never modify the reference or Static record. If the reference calculation produces an answer contract that cannot reproduce the current Static answer and explanation consistently, reject that candidate and return empty changes and staticQuestionChanges arrays with the incompatibility; do not overwrite current content or claim a match. Cite the chosen quizId and questionId and state that calculation logic was reused while Static-rendered content was preserved. Treat text after the command as content guidance, not permission to change Static output.",
}];

export function findDynamicConversationCommand(message: string): DynamicConversationCommand | undefined {
  const token = message.trim().split(/\s/, 1)[0];
  return dynamicConversationCommands.find(command => command.name === token);
}

type OptionSet = { choices?: Record<string, unknown>; otherChoiceKey?: string };

export function matchesDynamicOptionStructure(original: OptionSet, candidate: OptionSet): boolean {
  const originalKeys = Object.keys(original.choices ?? {});
  const candidateKeys = Object.keys(candidate.choices ?? {});
  const hasOther = Boolean(original.otherChoiceKey && originalKeys.includes(original.otherChoiceKey));
  return originalKeys.length > 0 && originalKeys.length === candidateKeys.length
    && (hasOther ? Boolean(candidate.otherChoiceKey && candidateKeys.includes(candidate.otherChoiceKey))
      : !candidate.otherChoiceKey);
}
