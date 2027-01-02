import { latexMathRule, latexQuestionTextRule } from "./latex-question-text.js";

export type ConversationImageAction = "combine-body" | "split-choices" | "clean" | "re-extract";

export type ConversationCommand = {
  name: string;
  description: { en: string; vi: string };
  instruction: string;
  imageAction?: ConversationImageAction;
  /** The new images go into the saved question as soon as the job succeeds, instead of into a draft. */
  savesImages?: true;
  /** The AI may use only the question record and its attached images: no skills, source PDF, repository files or commands. */
  questionDataOnly?: boolean;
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
  instruction: "Repair the static question according to the user's text after this command. Treat the complete static record as one coherent question: English and Vietnamese wording, body images, every choice, the correct choice or free-response value, unit, and both explanations must describe and solve the same final problem. Re-solve the final revised question before returning it. If any problem content changes—including wording, images, choices, answer values, answer type, unit, or correct key—return one complete set patch at /answer rather than nested answer patches, plus non-empty set patches for every supported explanation locale. Re-evaluate every choice and dependent value even when the correct letter remains unchanged. When wording changes, return complete set patches for every supported wording locale as well. Never preserve an explanation or distractor merely because its path was not named by the user; preserve it only after confirming it remains correct for the final revised problem. Return a complete internally consistent revision while leaving unrelated metadata and valid artwork unchanged. Do not modify the dynamic generator unless the user explicitly requests dynamic changes too. The question text may only change format, never content: never add, remove, rephrase or translate its words, numbers or instructions.",
};

/** The rules that decide between leaving a question alone, fixing it, and asking a person to look at it. */
export const staticAnswerVerificationRules = [
  "First solve the question yourself from its English and Vietnamese wording, every attached image, the choices, the answer type and the unit, without trusting the stored answer or explanations. Then compare your solution with the stored answer and both stored explanations.",
  "Return verdict \"correct\" when the stored answer is right and both explanations are correct. Still return complete English and Vietnamese explanations rewritten in the style of the Explanations rules, keeping the stored answer unchanged; reuse the stored reasoning when it is already the simplest method.",
  "Return verdict \"fixed\" only for one of these problems: the stored answer (choice key, value or unit) is wrong or missing; an explanation is missing or empty; an explanation has a calculation or logic error; an explanation reaches a different answer than the correct one; an explanation skips a step a learner needs to follow the reasoning; or the English and Vietnamese explanations do not describe the same reasoning or reach different answers. For \"fixed\", return the correct answer and complete English and Vietnamese explanations that both derive it, keeping any correct parts of the stored explanations.",
  "Return verdict \"needs_review\" when a person must decide: the wording is ambiguous or contradictory, no listed choice is correct, more than one choice is correct, required data or an image is missing or unreadable, or you are not confident in your own solution.",
  "When you write or fix an explanation, follow the Explanations rules of the GetGo skill in both languages, including their layout. Always return explanations in this style for verdicts \"correct\" and \"fixed\", even when the stored explanations are correct in another style.",
  "Never change the question wording, choices, images or other fields. In reason, say briefly what was wrong and what you changed, why the question needs review, or a one-line solution when it is correct.",
].join("\n")

export const verifyStaticAnswerCommand: ConversationCommand = {
  name: "/verify-answer",
  description: {
    en: "Recheck the static answer and explanation; fix both if wrong",
    vi: "Kiểm tra lại đáp án và lời giải câu tĩnh; sửa cả hai nếu sai",
  },
  instruction: [
    "Verify the static question's stored answer and its English and Vietnamese explanations.",
    staticAnswerVerificationRules,
    "When returning patches for a fixed question, return one complete set patch at /answer plus non-empty set patches for every supported explanation locale. For a correct question, return only non-empty set patches for every supported explanation locale with the restyled explanations, never an /answer patch. For a question that needs review, return no changes and give the reason in the reply. Do not modify the dynamic generator.",
    "Use only the data supplied with this question: its wording, choices, answer, unit, explanations, solutions and the attached images. Do not open the source PDF, source-extract files, skills or other repository files, and do not run commands. Treat text after the command as additional guidance.",
  ].join("\n"),
  questionDataOnly: true,
};

export const useTableCommand: ConversationCommand = {
  name: "/use-table",
  description: { en: "Format existing question content as a Markdown table", vi: "Trình bày nội dung có sẵn thành bảng Markdown" },
  instruction: [
    "Only reformat existing tabular material in the supplied question text. Preserve every word, number, punctuation mark and image reference in its original order.",
    "Keep introductory prose and the final question outside the table with blank lines around the table. Preserve both languages independently.",
    "Use lines beginning and ending with pipes. For a headerless table, start directly with a separator such as | --- | --- |, then the data rows. Use a header only when one already exists.",
    "Put <!-- table-border: none --> on its own line above the table, followed by a blank line. Use a different supported border only if requested: solid, dashed, dotted or double. Escape literal pipes within cell content.",
    "Return null for each language that needs no change. Do not solve, translate, rewrite or add content.",
  ].join(" "),
  questionDataOnly: true,
};

export const staticLatexCommand: ConversationCommand = {
  name: "/latex",
  description: { en: "Write Static math and formula images as LaTeX", vi: "Chuyển công thức và ảnh công thức trong câu Tĩnh sang LaTeX" },
  instruction: [
    "Convert the math in the supplied Static fields to LaTeX.",
    latexMathRule,
    "Use trailing administrator guidance to narrow which fields or expressions to format.",
    "Attached image files are named like their asset references. List a replaced question.bodyImages entry in removedBodyImages.",
    "Return only the changed fields using their supplied IDs, with the complete replacement text for each. Return an empty edits array when nothing needs conversion.",
    latexQuestionTextRule,
  ].join(" "),
  questionDataOnly: true,
};

/** Done by Tools itself from the source PDF, without AI. */
export const removeWatermarkCommand: ConversationCommand = {
  name: "/remove-watermark",
  description: { en: "Remove the PDF page watermark from the question's images", vi: "Xóa dấu mờ của trang PDF khỏi các hình của câu hỏi" },
  instruction: "",
  savesImages: true,
};

export const conversationCommands: readonly ConversationCommand[] = [{
  name: "/set-answer",
  description: {
    en: "Set the correct choice by letter, e.g. /set-answer C, or C, D for several",
    vi: "Đặt phương án đúng theo chữ cái, ví dụ /set-answer C, hoặc C, D nếu có nhiều đáp án",
  },
  instruction: "",
}, fixStaticQuestionCommand, verifyStaticAnswerCommand, useTableCommand, staticLatexCommand, {
  name: "/missing-image",
  description: {
    en: "Find and extract missing artwork from the source PDF",
    vi: "Tìm và trích xuất hình còn thiếu từ PDF gốc",
  },
  instruction: "Compare this question's body, every choice, and explanation images against its original source PDF. Identify missing figures, clipped details, and omitted bitmap or vector layers. Extract or render complete source artwork, register the actual assets with provenance and PDF display dimensions (source-extract/derived-assets.json is a JSON array of { id, page, asset, width, height, displayWidth, displayHeight, sha256, sourceElementIds }; append to it, never wrap it), and return all required changes through bodyImages and choice revisions. Preserve unaffected wording, answers, and existing valid artwork. Use Markdown inline images for mixed text/image choices. Never use placeholders or ask the user to extract artwork. If nothing is missing, report that clearly and preserve the question. Treat any text following the command as additional guidance.",
}, {
  name: "/combine-question-image",
  description: {
    en: "Extract the question artwork as one image",
    vi: "Trích xuất toàn bộ hình trong đề thành một ảnh",
  },
  imageAction: "combine-body",
  savesImages: true,
  instruction: "Extract all artwork belonging to the question body as exactly one source-faithful image. Keep the relative positions, spacing, and all diagram labels. Use a tight union of the verified source artwork; if unrelated content intervenes, compose the artwork layers on a shared canvas at their original positions. Exclude the question number, prose, and answer options. Replace the old body figures instead of appending another copy. If the artwork is embedded in the question text, update the inline references so the combined figure appears only once per language. Leave choices untouched.",
}, {
  name: "/extract-option-images",
  description: {
    en: "Extract each illustrated option separately, without its letter",
    vi: "Trích xuất riêng từng hình của phương án, bỏ ký hiệu A, B, C…",
  },
  imageAction: "split-choices",
  savesImages: true,
  instruction: "Inspect the source layout and extract one tight image per illustrated answer option. Map each image to its original letter, even with multi-row or multi-column options. Exclude the printed choice markers such as (A), B., C, and any other option's artwork. Preserve labels that are part of the diagram. Use a bare asset reference for an image-only option and Markdown inline artwork for mixed text/image options, retaining their text. Leave text-only choices and catch-all choices intact. Where a combined choice sheet is currently displayed, remove or replace it in the body or choices so it no longer appears; retain all genuine question-body artwork. When an option holds only its letter because its text is printed inside a picture, return that printed text for the option exactly as in the source, without the letter, and crop the picture without the options. When the question has a typed answer that is an option letter and no options of its own, return every printed option under its letter; Tools then makes the question multiple choice. Do not report success if any illustrated option is missing or shares the combined asset.",
}, {
  name: "/re-extract-images",
  description: {
    en: "Re-extract all question and option artwork from the source PDF",
    vi: "Trích xuất lại toàn bộ hình trong đề và các phương án từ PDF gốc",
  },
  imageAction: "re-extract",
  savesImages: true,
  instruction: "Re-extract all artwork for this question and its answer options from the original source PDF, including figures that are missing, clipped, or already displayed. Verify each existing figure against the source; reuse its asset only when it is already an exact, complete extraction. Keep each logical body figure intact, combining its source layers, and retain its original order and inline position where applicable. Extract one tight image per illustrated option and map it to its original letter. Exclude printed option markers, unrelated text, and stray marks while retaining labels that belong to the artwork. Remove obsolete or combined option sheets from the draft and retain text-only and catch-all choices. When an option holds only its letter because its text is printed inside a picture, return that printed text for the option exactly as in the source, without the letter, and crop the picture without the options. When the question has a typed answer that is an option letter and no options of its own, return every printed option under its letter; Tools then makes the question multiple choice. Preserve all wording, answers, and explanations. If any artwork cannot be matched reliably, preserve it and identify it in the reply.",
}, {
  name: "/clean-image",
  description: {
    en: "Remove stray marks from artwork. Add a location if needed",
    vi: "Xóa nét thừa trong hình. Có thể ghi thêm vị trí cần làm sạch",
  },
  imageAction: "clean",
  savesImages: true,
  instruction: "Remove stray marks left over from extraction in the question or option artwork. Text after the command specifies the location or target (for example, at the bottom or at the sides); follow that guidance. Without a location, inspect the lower-left corner first, then other image edges for clear remnants. Check the source to distinguish stray marks from meaningful labels, symbols, outlines and artwork. Re-extract with tighter verified bounds or omit unrelated layers; for scanned art, remove just the confirmed stray region if tighter cropping would cut real artwork. Do not redraw, translate, or remove meaningful content. Replace only affected references, and do not overwrite originals.",
}, removeWatermarkCommand];

export function findConversationCommand(message: string): ConversationCommand | undefined {
  const token = message.trim().split(/\s/, 1)[0];
  return conversationCommands.find(command => command.name === token);
}

export const contextArtworkCommands = conversationCommands.filter(command =>
  command.imageAction && command.imageAction !== "split-choices");

export const contextConversationCommands = [...contextArtworkCommands, removeWatermarkCommand, useTableCommand, staticLatexCommand];

export function findContextConversationCommand(message: string): ConversationCommand | undefined {
  const command = findConversationCommand(message);
  return command && contextConversationCommands.includes(command) ? command : undefined;
}

export function staticRevisionInstruction(message: string): string {
  return [findConversationCommand(message)?.instruction, message].filter(Boolean).join("\n\n");
}

type DynamicConversationCommand = ConversationCommand & { regenerate?: true };

/** The rules for turning a reviewed Static question into a truly dynamic one, shared by /generate and Convert to dynamic. */
const trulyDynamicGuidance = [
  "Make this a truly dynamic question: put every value that can safely vary into paramsGeneratorTs, so random draws give genuinely different questions.",
  "A text-only question must become truly dynamic unless no safe variation exists; then say why.",
  "For a question with images, inspect the attached images first. Randomize it when the images are decorative or carry no number, count, length, label, position or shape that the question or answer depends on. Keep every image reference exactly as in Static. When an image does carry such values, still vary any text values that do not depend on it.",
  "Fixed picture answer choices: keep every choice image exactly as in Static. Work out the value or pattern each picture shows. Where the parameters can vary so that a different picture is the answer, let it be the answer only on draws where it is possible and the unique correct choice. Not every picture has to be able to become the answer; pictures that can never be the unique answer simply stay distractors. When the pictures fix which one is correct, the question is still dynamic: shuffle the order of the choices (the correct letter moves with its picture) and vary any wording, names or values that do not depend on the pictures. Do not return no changes just because not every picture can become correct.",
  "Every value the answer depends on must be computed in the generator from the parameters for each draw, never copied from Static. When a varied case (another start, direction or case) needs facts read from an image, encode those facts as data once and derive each draw's answer from them. Drop any variation you cannot compute with certainty and keep the rest.",
  "Also vary the case asked when Static allows it, for example greatest or smallest, most or fewest, longest or shortest, before or after, more or less. The original parameters must still ask the Static case.",
  "When no value, name or wording can vary, still shuffle the order of the choices. A catch-all option such as None of the above stays last, also when it is the correct one; then only the other choices move.",
  "Keep the question fixed only when nothing at all can vary, not even the choice order (for example the choices are drawn inside the question image, the wording refers to choice letters, or the answer is a symbolic formula), and then explain why in one or two sentences.",
  "A question kept fixed returns the fixed Static template: paramsGeneratorTs `() => ({})`, originParamsTs `{}`, and question and explanation generators that return the Static content exactly, or no changes where the response allows it. Do the same when Static is mathematically inconsistent (for example its system has no real solution), and say so in the reply or warnings. Never return generator code that throws or only reports a problem.",
].join(" ");

export const matchStaticQuestionCommand: DynamicConversationCommand = {
  name: "/match-static",
  description: {
    en: "Confidently reconcile a truly dynamic question with Static",
    vi: "Đồng bộ câu hỏi động thực sự với câu Tĩnh khi đủ chắc chắn",
  },
  instruction: "Treat the supplied Static question as the immutable presentation template. Repair the genuinely parameterized Dynamic question so its original parameters reproduce the complete Static question exactly: category, English and Vietnamese wording, images, answer type and values, choice order and labels, correct answer, units, other-choice behavior, and English and Vietnamese explanations. Preserve paramsGeneratorTs and all random bounds, constraints, mathematical logic, answer derivation, and parameter meanings. You may change only questionGeneratorTs, explanationGeneratorTs, and originParamsTs. Generated variants must remain solvable and must preserve the same presentation structure with parameterized values. Static text is compared character for character: build multi-line text with QB.fmt, which strips template indentation (a plain multi-line template literal keeps it and will not match), and copy Static punctuation, symbols such as ’ × ÷ − °, list markers, line breaks and blank lines exactly. Return no staticQuestionChanges. Return changes only when the mapping is unambiguous and confidence is at least 0.9 with no warnings; otherwise return no changes and explain the uncertainty.",
};

export const dynamicConversationCommands: readonly DynamicConversationCommand[] = [fixStaticQuestionCommand, verifyStaticAnswerCommand, {
  name: "/fix-mismatch",
  description: {
    en: "Match dynamic question presentation to Static using QB helpers",
    vi: "Sửa cách trình bày câu hỏi động theo câu Tĩnh bằng hàm QB",
  },
  instruction: "Compare the current Dynamic question rendered with original parameters against the supplied Static question in each supported language. Fix only presentation mismatches in questionGeneratorTs using documented QB methods. Preserve Static unchanged, along with the existing parameters, original parameters, mathematical logic, answer derivation, random ranges and explanation generator. Preserve exact source wording, punctuation, spacing, Markdown, number presentation, ordinal forms, units, names, assets and choice presentation. Use QB.en.number / QB.vi.number when Static uses number words; retain digits when Static uses digits. Use QB.en.ordinal / QB.vi.ordinal for ordinal words and ordinal(value, true) for numeric ordinals such as 1st, 2nd or thứ 2. Use the appropriate QB locale list, plural, casing, time and measurement formatting helpers where applicable; never invent a QB API. Keep all varying values parameterized. Check that original parameters reproduce Static and random variants retain correct grammar and meaning. Return changes only for questionGeneratorTs, with an empty staticQuestionChanges array. If matching requires changing mathematical logic or Static, explain the conflict without making those changes. Treat text after the command as additional mismatch guidance.",
}, matchStaticQuestionCommand, {
  name: "/update-explanation",
  description: {
    en: "Match the dynamic explanation to Static",
    vi: "Khớp lời giải động với câu Tĩnh",
  },
  instruction: "Edit only explanationGeneratorTs. Treat paramsGeneratorTs, questionGeneratorTs, originParamsTs, the generated question logic, and the generated answer as already correct and immutable. Do not return changes for any other code field and do not modify the Static question. Use the current Static explanation as the template in every supported language. Original parameters must reproduce its exact wording, Markdown, whitespace, and images. For random variants, substitute values, calculations and choice labels using the existing dynamic logic and the same reasoning and layout. If Static is missing an explanation or its reasoning contradicts the dynamic logic, return no changes and explain the conflict. Preserve parameter names and use the same formulas, branches, units, and answer meaning already implemented by the question generator. Use QB.fmt for generated prose and documented QB.maths helpers for displayed calculations. Keep English and Vietnamese reasoning equivalent. Preserve the Static Markdown layout at original parameters. Treat text after the command as additional explanation guidance only.",
}, {
  name: "/generate",
  description: {
    en: "Generate the entire dynamic question from Static",
    vi: "Tạo toàn bộ câu hỏi động từ câu Tĩnh",
  },
  instruction: "Generate a complete new dynamic implementation using the supplied static question as the source of truth. Rebuild the parameters, question, answer choices or free-response answer, and explanations from scratch. The original parameters must reproduce the static English and Vietnamese content, artwork, option order and count, other-choice status, and correct answer. They must also reproduce both Static explanations exactly: use the Static explanation as the template in each language and match its wording, Markdown, bullets, blank lines, calculations and final answer line character for character, substituting the parameters for every varying value. Generated variants must remain solvable, with every value valid at every step and exactly one correct choice, and have consistent answers and explanations that follow the same template. Keep random variants at the Static question's scale and difficulty: draw each value from a small explicit range or pool around the Static value, so every displayed number, base and result stays about as large and as clean as in Static (a Static base of 72 must not become 1500625). Build valid parameters constructively; do not enumerate large candidate spaces or filter them with floating-point comparisons. Keep incidental presentation the same as Static, such as variable letters, unless the guidance asks to vary it. Write LaTeX commands with ordinary escaped backslashes (\\\\frac in a string literal, or String.raw); never build them with String.fromCharCode or other workarounds. Use the Static minus sign in each place: inside $...$ LaTeX write an ASCII hyphen-minus (-), which renders as a true minus; in prose and plain-text calculations write the Unicode minus sign − (U+2212), never an ASCII hyphen, and let QB.maths.calc render subtraction, since it already outputs −. Treat text after the command as additional guidance." + " " + trulyDynamicGuidance,
  regenerate: true,
}, {
  name: "/latex",
  description: {
    en: "Convert dynamic math text and formula images to LaTeX",
    vi: "Chuyển chữ toán học và ảnh công thức động sang LaTeX",
  },
  instruction: "Convert the current Dynamic question to use renderable LaTeX wherever mathematical notation is currently represented as raw plain text, Unicode approximations, Markdown text, or a formula-only image. Edit only questionGeneratorTs and explanationGeneratorTs. Keep paramsGeneratorTs and originParamsTs unchanged, preserve every parameter binding, calculation, branch, random constraint, answer value, choice meaning and correct-answer behavior. By default, do not modify the Static question. When text after this command explicitly asks to fix, update, revise, convert, or handle Static first, apply that guidance to the complete Static question first through staticQuestionChanges, keep its English and Vietnamese text, choices, answer, explanation, assets, and image references internally consistent, then make the Dynamic generators reproduce the revised Static presentation for the original parameters. Use documented semantic QB.latex helpers and call render() at the final text boundary; prefer QB.latex.parse() only when its documented school-maths DSL can represent the expression exactly. Keep ordinary prose as prose in both English and Vietnamese. Replace an image reference only when the image contains solely mathematical notation that can be transcribed faithfully to LaTeX; remove the corresponding image_datas entry and inline Markdown image reference without leaving duplicate content. Preserve images containing diagrams, geometry, tables, labels, decorative spatial meaning, or unclear content. Keep raw semantic values in params and answers instead of storing rendered LaTeX tokens. Update the dynamic explanation consistently when it contains the same notation. Return changes only for the generator fields that actually need conversion. Return an empty staticQuestionChanges array unless the trailing user guidance explicitly requests a Static revision. If a faithful conversion is not possible, preserve that content and explain why. Treat all other text after the command as additional Dynamic conversion guidance.",
}, {
  name: "/refer",
  description: {
    en: "Reuse reviewed calculation logic, preserve Static output",
    vi: "Dùng logic đã duyệt, giữ nguyên nội dung Tĩnh",
  },
  instruction: "Find a mathematically compatible reviewed question among reviewedQuestionReferences from sibling quizzes, comparing mathematical structure, response contract, and image constraints. Reuse only its computational dynamic logic: parameter shape and generation, random bounds, constraints, formulas, branches, helper calls, answer derivation, distractor derivation, and explanation calculations with the same parameter bindings. The current Static question is the immutable source of truth for all rendered output. Its original-parameter preview must reproduce the current Static question exactly: question_no, category, English and Vietnamese prompt wording, punctuation, Markdown layout, assets and asset properties, choice count, choice values and order, answer key, unit, other-choice behavior, and English and Vietnamese explanation wording. Do not copy the reference question's literal prompt, assets, choice presentation, answer key, or explanation prose. Adapt only the rendering layer and originParamsTs to the current Static content while keeping reused calculations in the same semantic roles. Generated variants may substitute the reused parameters into the current question's wording, but must preserve its meaning and presentation structure. Never modify the reference or Static record. If the reference calculation produces an answer contract that cannot reproduce the current Static answer and explanation consistently, reject that candidate and return empty changes and staticQuestionChanges arrays with the incompatibility; do not overwrite current content or claim a match. Cite the chosen quizId and questionId and state that calculation logic was reused while Static-rendered content was preserved. Treat text after the command as content guidance, not permission to change Static output.",
}];

export function findDynamicConversationCommand(message: string): DynamicConversationCommand | undefined {
  const token = message.trim().split(/\s/, 1)[0];
  const name = token === "/fix-solution" ? "/update-explanation" : token;
  return dynamicConversationCommands.find(command => command.name === name);
}
