import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import type { DynamicStaticQuestionChange, QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { plainMathSymbols } from "../../../shared/domain/styled-math-symbols.js";
import { questionTextContent, sameQuestionContent, textOf } from "./keep-question-text.js";

/** The rule for LaTeX conversions, which may also turn a picture of text or formulas into LaTeX. */
export const latexQuestionTextRule = "This is a LaTeX conversion. You may rewrite text as LaTeX, and replace an image that shows only text or formulas with LaTeX, in every language that shows it. Look at the attached image first and transcribe all of it exactly, line by line, where the image was; put words inside it in \\text{...}. An image listed separately from the text is a body image: write its LaTeX in the text of every language and remove it from the body images. An answer choice that is only an image (asset:...) becomes the LaTeX of what it shows, under the same choice key. Keep an image that holds a figure, diagram, drawing or anything you cannot read with certainty. The meaning is fixed: same numbers, operators and words in the same order. Do not add, drop, rephrase, solve or translate anything. If the text looks wrong, keep it and say so in the reply.";

/** How math is written. Shared by /latex, the quiz-wide LaTeX job and the PDF import. */
export const latexMathRule = [
  "Write all math as renderable LaTeX, $...$ inline and $$...$$ for display math, never plain Unicode math next to LaTeX:",
  "fractions, also Unicode ones (½x – 1 becomes $\\frac{1}{2}x - 1$), roots, powers, simple arithmetic (2 × 2 = 4 becomes $2 \\times 2 = 4$), equations and inequalities,",
  "set notation ({a, b} becomes $\\{a, b\\}$), subscripts (d1, d2, . . ., d12 or d₁ becomes $d_1, d_2, \\ldots, d_{12}$), angles, and variables or point names used as math in a sentence.",
  "Put each whole expression in one span, operators and numbers included: $\\overline{2A} + \\overline{A9} = 73$, never $\\overline{2A}$ + $\\overline{A9}$ = 73.",
  "An answer blank belongs to its expression: 5 + 17 = 13 + (     ) becomes $5 + 17 = 13 + (\\ \\ \\ \\ \\ )$, never $5 + 17 = 13 +$ (     ).",
  "Keep prose, ordinals such as 1st, amounts with a unit such as 5 cm, answer letters and a choice that is only a plain number as they are.",
  "Leave already renderable notation alone. Inside a Markdown table, escape pipes in math or use \\mid.",
].join(" ");

/** True when an administrator's message asks for LaTeX. */
export const requestsLatex = (message: unknown): boolean => typeof message === "string" && /\b(?:la\s?tex|katex)\b/i.test(message);

/** Text for the reply, in the administrator's languages. */
type Message = { en: string; vi: string };

export interface LatexTextCheck {
  /** Why the edit was refused, for the reply. */
  problem?: Message;
  /** Asset paths of inline images that became LaTeX. */
  replaced: string[];
  /** The text gained LaTeX that stands for a removed body image. */
  addsBodyLatex: boolean;
}

const imagePattern = /!\[[^\]\r\n]*\]\((asset:[^\s)]+)\)/g;
const replacedMark = "\uE000";
const optionalMark = "\uE001";

const pathOf = (reference: string) => imageAssetPath(reference) ?? reference;
const inlinePaths = (text: string) => inlineImageAssetReferences(text).map(pathOf);

/** Where the updated text first differs, as a short excerpt of both. */
function difference(original: string, updated: string): Message {
  let start = 0;
  while (start < original.length && original[start] === updated[start]) start++;
  const excerpt = (value: string) => value.slice(Math.max(0, start - 12), start + 24).replace(/[\uE000\uE001]/g, " ") || "∅";
  const [from, to] = [excerpt(original), excerpt(updated)];
  return { en: `its words, numbers or symbols changed (“${from}” became “${to}”, spaces left out)`,
    vi: `chữ, số hoặc ký hiệu bị thay đổi (“${from}” thành “${to}”, đã bỏ khoảng trắng)` };
}

/** A PDF can store a bar as a combining mark after every letter (a\u0305b\u0305). Read it as the \overline{ab} it prints. */
function withLatexBars(text: string): string {
  const math = mathTextSourceRanges(text);
  return text.replace(/(?:[A-Za-z0-9]\u0305)+/g, (run, offset: number) => {
    const bar = `\\overline{${run.replace(/\u0305/g, "")}}`;
    return math.some(({ start, end }) => offset >= start && offset < end) ? bar : `$${bar}$`;
  });
}

/** The question is about digits, so letters written together can be one number: abc is $\\overline{abc}$, not a × b × c. */
export const aboutDigits = (texts: string[]) => texts.some(text => /\bdigits?\b|chữ số/i.test(text));

/**
 * Leaves out the bars a conversion added over a number written with letters. A PDF's text has no bars, so $\\overline{abc}$
 * is stored as "abc". A bar that was there already must stay.
 */
function withoutAddedBars(original: string, updated: string): string {
  const bar = /\\overline\s*\{\s*((?=[A-Za-z0-9\s]*[A-Za-z])[A-Za-z0-9](?:\s*[A-Za-z0-9])+)\s*\}/g;
  const plain = (group: string) => group.replace(/\s/g, "");
  const kept = [...original.matchAll(bar)].map(match => plain(match[1]!));
  return updated.replace(bar, (whole, group: string) => {
    const index = kept.indexOf(plain(group));
    if (index < 0) return `{${group}}`;
    kept.splice(index, 1);
    return whole;
  });
}

/**
 * Compares a LaTeX conversion with the original text. Everything outside a replaced image must keep its content; where
 * an image was, only new LaTeX may stand. `bodyImageRemoved` also allows LaTeX on a line of its own anywhere, because a
 * body image has no position in the text.
 */
export function checkLatexText(storedText: string, proposedText: string, options: { bodyImageRemoved?: boolean; digitNumbers?: boolean } = {}): LatexTextCheck {
  // Styled letters first: a PDF can store a bar over 𝑎 as well as over a.
  const [originalText, updatedText] = [storedText, proposedText].map(text => withLatexBars(plainMathSymbols(text))) as [string, string];
  // A picture-only choice is a bare reference; read it like an image inside text.
  const [original, updated] = [originalText, options.digitNumbers ? withoutAddedBars(originalText, updatedText) : updatedText].map(text => /^\s*asset:\S+\s*$/.test(text) ? `![Choice](${text.trim()})` : text) as [string, string];
  const kept = new Set(inlinePaths(updated));
  const before = inlinePaths(original);
  const replaced = [...new Set(before.filter(image => !kept.has(image)))];
  const refuse = (problem: Message): LatexTextCheck => ({ problem, replaced: [], addsBodyLatex: false });
  if ([...kept].some(image => !before.includes(image))) return refuse({ en: "it adds an image that was not there", vi: "có thêm hình không có trong đề" });
  if (JSON.stringify(before.filter(image => kept.has(image))) !== JSON.stringify(inlinePaths(updated)))
    return refuse({ en: "the kept images are repeated or in another order", vi: "các hình giữ lại bị lặp hoặc đổi thứ tự" });

  let marked = original.replace(imagePattern, (image, reference: string) =>
    replaced.includes(pathOf(reference)) ? replacedMark : image);
  if (options.bodyImageRemoved) marked = [optionalMark, ...marked.split("\n").flatMap(line => [line, optionalMark])].join("\n");
  const source = questionTextContent(marked, true);
  const target = questionTextContent(updated, true);
  const plainSource = source.replace(/[\uE000\uE001]/g, "");
  if (!replaced.length && plainSource === target) return { replaced, addsBodyLatex: false };
  if (!/[\uE000\uE001]/.test(source)) return refuse(difference(source, target));

  // A replacement may hold math and the punctuation between formulas, never prose or numbers typed outside math.
  const formula = (value: string) => value.replace(/[\s,;:.]/g, "");
  const math = formula(mathTextSourceRanges(updated).map(({ start, end }) => questionTextContent(updated.slice(start, end), true)).join(""));
  const isMath = (value: string) => Boolean(formula(value)) && math.includes(formula(value));

  const literals = source.split(/[\uE000\uE001]+/);
  const required = (source.match(/[\uE000\uE001]+/g) ?? []).map(mark => mark.includes(replacedMark));
  const failed = new Set<string>();
  const match = (index: number, position: number): boolean => {
    if (index === literals.length) return position === target.length;
    const key = `${index}:${position}`;
    if (failed.has(key)) return false;
    const literal = literals[index]!;
    const last = index === literals.length - 1;
    // The first literal starts the text; every other one follows a gap.
    for (let start = position; start <= target.length - literal.length; start++) {
      if (index === 0 && start > 0) break;
      if (last && start + literal.length !== target.length) continue;
      if (!target.startsWith(literal, start)) continue;
      const gap = target.slice(position, start);
      if (index > 0 && !(isMath(gap) || (!required[index - 1] && !gap.trim()))) continue;
      if (match(index + 1, start + literal.length)) return true;
    }
    failed.add(key);
    return false;
  };
  if (!match(0, 0)) return refuse(replaced.length && plainSource === target
    ? { en: "an image was removed without LaTeX in its place", vi: "hình bị xóa mà không có LaTeX thay thế" }
    : { en: "the text around the new LaTeX is not the original text, or the image's content is not in LaTeX",
      vi: "phần chữ quanh LaTeX mới không giống đề gốc, hoặc nội dung hình chưa được viết bằng LaTeX" });
  const withoutBody = options.bodyImageRemoved ? checkLatexText(original, updated, { digitNumbers: options.digitNumbers }) : undefined;
  return { replaced, addsBodyLatex: Boolean(withoutBody?.problem) };
}

/** One text of the question. Only wording has a language: there, an image must be replaced in every language or in none. */
export type LatexTextField = { id: string; label: string; language?: "en" | "vi"; original: string; updated: string };

const imageNames = (paths: string[]) => paths.map(image => image.split("/").at(-1)).join(", ");

/**
 * Checks all texts of one conversion together. Pass every wording field, unchanged ones too, so that a language that
 * still needs its image is seen. `notes` tells the administrator what was refused and which images were replaced.
 */
export function checkLatexFields(fields: LatexTextField[], removedBody: string[], locale?: unknown) {
  const message = (value: Message) => locale === "vi" ? value.vi : value.en;
  const refused = new Map<string, Message>();
  const digitNumbers = aboutDigits(fields.map(field => field.original));
  const checks = new Map(fields.map(field => [field.id, checkLatexText(field.original, field.updated,
    { digitNumbers, bodyImageRemoved: removedBody.length > 0 && Boolean(field.language) })]));
  for (const { id } of fields) {
    const problem = checks.get(id)!.problem;
    if (problem) refused.set(id, problem);
  }
  const active = (field: LatexTextField) => !refused.has(field.id);
  const halfReplaced = (images: string[]): Message => ({ en: `${imageNames(images)} was not replaced by LaTeX in every language`,
    vi: `${imageNames(images)} chưa được thay bằng LaTeX ở mọi ngôn ngữ` });
  const wording = fields.filter(field => field.language);
  const languages = [...new Set(wording.map(field => field.language))];
  const bodyReplaced = () => removedBody.length > 0 && languages.length > 0 && languages.every(language =>
    wording.some(field => field.language === language && active(field) && checks.get(field.id)!.addsBodyLatex));
  // Refusing one field can leave an image replaced in one language only, so repeat until nothing changes.
  for (let size = -1; size !== refused.size;) {
    size = refused.size;
    const shown = new Set(wording.flatMap(field => inlinePaths(active(field) ? field.updated : field.original)));
    const bodyDone = bodyReplaced();
    for (const field of wording.filter(active)) {
      const half = checks.get(field.id)!.replaced.filter(image => shown.has(image));
      if (half.length) refused.set(field.id, halfReplaced(half));
      else if (checks.get(field.id)!.addsBodyLatex && !bodyDone) refused.set(field.id, halfReplaced(removedBody));
    }
  }
  const bodyKept = removedBody.length > 0 && !bodyReplaced();
  const replacedIn = (items: LatexTextField[]) => items.filter(active).flatMap(field => checks.get(field.id)!.replaced);
  /** Images the question's wording no longer shows; an image list must not show them either. */
  const replacedWording = [...new Set([...(bodyKept ? [] : removedBody), ...replacedIn(wording)])];
  const replaced = [...new Set([...replacedWording, ...replacedIn(fields)])];
  /** Only what was refused; `notes` also names replaced images. */
  const reasons = [
    ...fields.filter(field => refused.has(field.id)).map(field => message({
      en: `Not changed: ${field.label}, because ${refused.get(field.id)!.en}.`,
      vi: `Không đổi: ${field.label}, vì ${refused.get(field.id)!.vi}.` })),
    ...(bodyKept ? [message({ en: `Image kept: ${imageNames(removedBody)}, because its LaTeX is not in every language's text.`,
      vi: `Giữ lại hình: ${imageNames(removedBody)}, vì LaTeX của hình chưa có trong đề ở mọi ngôn ngữ.` })] : []),
  ];
  const notes = [
    ...reasons,
    ...(replaced.length ? [message({
      en: `Image replaced by LaTeX: ${imageNames(replaced)}. Compare the new LaTeX with the PDF. The image file is kept, and after saving you can undo this from the question's review history.`,
      vi: `Đã thay hình bằng LaTeX: ${imageNames(replaced)}. Hãy so sánh LaTeX mới với PDF. Tệp hình vẫn được giữ, và sau khi lưu có thể hoàn tác trong lịch sử duyệt của câu hỏi.` })] : []),
  ];
  return { refused: new Set(refused.keys()), replaced, replacedWording, bodyKept, notes, reasons };
}

/** `latexImages` for a result that replaced images: the body image list without them, when it changes. */
export function latexImagesResult(question: QuizQuestionRecord, check: Pick<ReturnType<typeof checkLatexFields>, "replaced" | "replacedWording">, body: unknown = question.image_datas): Pick<StaticQuestionAnswerResult, "latexImages"> {
  if (!check.replaced.length) return {};
  const images = Array.isArray(body) ? body.filter((image): image is string => typeof image === "string") : [];
  const left = images.filter(image => !check.replacedWording.includes(pathOf(image)));
  return { latexImages: left.length === images.length ? {} : { body: left } };
}

const wordingField = (question: QuizQuestionRecord, key: "text_en" | "text_vn", updated: string): LatexTextField[] => {
  const original = textOf(question[key]);
  const english = key === "text_en";
  return original.trim() ? [{ id: key, label: english ? "English text" : "Vietnamese text", language: english ? "en" : "vi", original, updated }] : [];
};
const bodyPaths = (value: unknown) => (Array.isArray(value) ? value : []).filter((image): image is string => typeof image === "string").map(pathOf);

type Revision = NonNullable<StaticQuestionAnswerResult["revision"]>;

/** keepQuestionText for a free AI edit whose message asks for LaTeX. */
export function keepLatexRevision(question: QuizQuestionRecord, revision: Revision, locale?: unknown): { revision: Revision; notes: string[]; reasons: string[] } & Pick<StaticQuestionAnswerResult, "latexImages"> {
  const fields = [...wordingField(question, "text_en", revision.textEn), ...wordingField(question, "text_vn", revision.textVi)];
  const choices = (question.answer as { choices?: Record<string, unknown> } | undefined)?.choices ?? {};
  for (const { key, value } of revision.choices) {
    const original = choices[key];
    if (typeof original === "string" && original !== value) fields.push({ id: `choices.${key}`, label: `choice ${key}`, original, updated: value });
  }
  const samePictures = (field: LatexTextField) => field.language || !/asset:/.test(field.original) || field.original === field.updated;
  if (fields.every(field => samePictures(field) && sameQuestionContent(field.original, field.updated))) return { revision, notes: [], reasons: [] };
  const left = revision.bodyImages ? bodyPaths(revision.bodyImages) : undefined;
  const check = checkLatexFields(fields, left ? bodyPaths(question.image_datas).filter(image => !left.includes(image)) : [], locale);
  const text = (id: string, updated: string) => check.refused.has(id) ? textOf(question[id]) : updated;
  const next = { ...revision, textEn: text("text_en", revision.textEn), textVi: text("text_vn", revision.textVi),
    choices: revision.choices.filter(choice => !check.refused.has(`choices.${choice.key}`)),
    ...(check.bodyKept ? { bodyImages: null } : {}) };
  return { revision: next, notes: check.notes, reasons: check.reasons, ...latexImagesResult(question, check, next.bodyImages ?? question.image_datas) };
}

/** keepPatchedQuestionText for a dynamic conversation whose message asks for LaTeX: a refused text also keeps its images. */
export function keepLatexPatches(question: QuizQuestionRecord, changes: DynamicStaticQuestionChange[], locale?: unknown): { changes: DynamicStaticQuestionChange[]; notes: string[] } {
  const patched = (key: "text_en" | "text_vn" | "image_datas") => changes.reduce<unknown>((value, change) => {
    const [, field, index] = change.path.split("/");
    if (field !== key) return value;
    if (index === undefined) return change.operation === "remove" ? undefined : change.value;
    const items = Array.isArray(value) ? [...value] : [];
    if (change.operation === "remove") items.splice(Number(index), 1);
    else items[index === "-" ? items.length : Number(index)] = change.value;
    return items;
  }, question[key]);
  const fields = [...wordingField(question, "text_en", textOf(patched("text_en"))), ...wordingField(question, "text_vn", textOf(patched("text_vn")))];
  if (fields.every(field => sameQuestionContent(field.original, field.updated))) return { changes, notes: [] };
  const left = bodyPaths(patched("image_datas"));
  const check = checkLatexFields(fields, bodyPaths(question.image_datas).filter(image => !left.includes(image)), locale);
  return { notes: check.notes, changes: check.refused.size || check.bodyKept
    ? changes.filter(change => !/^\/(?:text_en|text_vn|image_datas)(?:\/|$)/.test(change.path)) : changes };
}
