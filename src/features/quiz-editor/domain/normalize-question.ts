import { vietnameseChoicesOf } from "./vietnamese-choices.js";
import { vietnameseChoicesInPrompt, withoutVietnameseOptions } from "./vietnamese-prompt-options.js";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { resolveSourceImageMarkers } from "./source-image-markers.js";
import { hideMoneyDollars, showMoneyDollars } from "../../../shared/domain/money-dollars.js";
import { plainMathSymbolsIn } from "../../../shared/domain/styled-math-symbols.js";
import { restorePdfQuotesIn } from "../../../shared/domain/pdf-quotes.js";
import { continuesExpression, isExpressionLine } from "./expression-line.js";
import { ownLineText } from "./own-line-maths.js";
import { normalizeChoiceMarkdown } from "../../../shared/domain/choice-markdown.js";

// Rule-based (no AI) clean-up for a static question draft. The text rules are
// ported from the quiz repository's tested content tools:
//   tools/question-line-wraps.mjs, tools/v3-question-newlines.mjs and
//   tools/normalize-punctuation-spacing.mjs.

// Tables and number grids (numbers lined up with spaces) keep their layout.
const MATH_SEGMENT = /(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|`[^`\n]*`)/g;
const isMarkdownTableLine = (line: string) => /^\s*\|/.test(line);
const isTableOrGridLine = (line: string) => isMarkdownTableLine(line)
  || /^[\s\d.,+\-×x÷*/=?_]+$/u.test(line) && /\S {2,}\S/.test(line.trim());

// ---- Line wraps: join lines that split one sentence (question-line-wraps.mjs) ----
// The words of a formula are its commands and units ("\\triangle", "\\text{ liter}"), not a sentence.
const withoutFormulaWords = (line: string) => line.replace(/\$[^$\n]+\$/g, formula => formula
  .replace(/\\(?:text|mathrm|operatorname)\s*\{[^{}]*\}/g, " ").replace(/\\[A-Za-z]+/g, " "));
// "1 liter = 1000 milliliter": a fact of its own, only quantities with their units.
const QUANTITY = String.raw`(?:\d+(?:[.,]\d+)*(?:\s*\/\s*\d+)?|\(\s*\)|_{2,}|\?)(?: ?[\p{L}\p{M}²³-]+){0,2}`;
const QUANTITY_EQUATION = new RegExp(`^${QUANTITY}(?:\\s*[+\\-−–×÷*]\\s*${QUANTITY})*\\s*=\\s*${QUANTITY}(?:\\s*[+\\-−–×÷*]\\s*${QUANTITY})*[.,;]?$`, "u");
const structuralLine = (line: string) =>
  /^\s*(?:[-*•·‣◦▪●∙]\s|\d+[.)]\s|[A-E][.)]\s|#{1,6}\s|\|)/.test(line)
  || /^\s*(?:asset:\S+\s*$|\$\$|\\\[|\\\]|```|!\[)/.test(line)
  || /^[\p{L}][\p{L}\p{M} .’'’-]{0,60}:\s*["“”„«‘]/u.test(line)
  || (/[=<>≤≥]/.test(line) && !/[A-Za-zÀ-ỹ]{3,}/.test(withoutFormulaWords(line)))
  || QUANTITY_EQUATION.test(line)
  || isTableOrGridLine(line);

export function joinSoftLineWraps(value: string): string {
  if (!/[\r\n]/.test(value)) return value;
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  let result = "", previous = "", paragraph = false, list = false, ownExpression = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { paragraph = true; continue; }
    const expression = isExpressionLine(line) && !continuesExpression(previous, line);
    const boundary: boolean = paragraph || expression || (ownExpression && !continuesExpression(previous, line))
      || structuralLine(previous) || structuralLine(line) || /[.!?:;…][”’"')\]]*$/.test(previous);
    const keepBlank = paragraph && (list || isMarkdownTableLine(previous) || isMarkdownTableLine(line));
    result += result ? (keepBlank ? "\n\n" : boundary ? "\n" : " ") : "";
    if (paragraph) list = false;
    list ||= /^(?:[-+*]|\d{1,9}[.)])\s/.test(line);
    ownExpression = expression || (ownExpression && !boundary);
    result += line; previous = line; paragraph = false;
  }
  return result;
}

// ---- Blank lines (v3-question-newlines.mjs) ----
const BULLET_LINE = /^\s*(?:[-+*•·‣◦▪●∙]|\d{1,9}[.)])\s+/u;
const STANDALONE_BULLET_LINE = /^(\s*)((?:[-+*•·‣◦▪●∙]|\d{1,9}[.)]))\s*$/u;

function joinStandaloneBulletLines(lines: string[]): string[] {
  const joined: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.replace(/[ \t]+$/u, "");
    const marker = STANDALONE_BULLET_LINE.exec(line);
    if (!marker) { joined.push(line); continue; }
    let contentIndex = index + 1;
    while (contentIndex < lines.length && !lines[contentIndex]!.trim()) contentIndex += 1;
    const content = lines[contentIndex]?.replace(/[ \t]+$/u, "");
    if (!content || BULLET_LINE.test(content) || STANDALONE_BULLET_LINE.test(content)) { joined.push(line); continue; }
    joined.push(`${marker[1]}${marker[2]} ${content.trimStart()}`);
    index = contentIndex;
  }
  return joined;
}

export function normalizeBlankLines(value: string): string {
  if (!/[\r\n]/.test(value)) return value;
  const lines = joinStandaloneBulletLines(value.replace(/\r\n?/g, "\n").split("\n"));
  const normalized: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.replace(/[ \t]+$/u, "");
    if (line.trim()) { normalized.push(line); continue; }
    const previous = normalized.at(-1);
    const next = lines.slice(index + 1).find(candidate => candidate.trim());
    if (previous && next && (
      isMarkdownTableLine(previous) || isMarkdownTableLine(next)
      || (BULLET_LINE.test(previous) && !BULLET_LINE.test(next))
    )) normalized.push("");
  }
  return normalized.join("\n");
}

// ---- Punctuation spacing (normalize-punctuation-spacing.mjs) ----
const FULL_WIDTH: Record<string, string> = { "．": ".", "？": "?", "！": "!", "，": ",", "：": ":", "；": ";", "＂": "\"" };
const WORD_START = /[\p{L}\p{N}"“‘$!]/u;

export function normalizePunctuationSpacing(value: string): string {
  let out = value;
  out = out.replace(/([\p{L}\p{N}]?)＂([^＂\n]+?)＂([\p{L}\p{N}]?)/gu,
    (_m, before: string, inner: string, after: string) => `${before}${before ? " " : ""}"${inner}"${after ? " " : ""}${after}`);
  out = out.replace(/ *([．？！，：；＂])( *)/gu, (match: string, mark: string, trailing: string, offset: number, whole: string) => {
    const next = whole[offset + match.length];
    const ascii = FULL_WIDTH[mark]!;
    if (mark === "＂") return ascii + trailing;
    if (next !== undefined && WORD_START.test(next)) return `${ascii} `;
    return ascii + trailing;
  });
  out = out.replace(/([.?!,;:]) {2,}(?=[\p{L}\p{N}"“‘$])/gu, "$1 ");
  return out;
}

// ---- Repeated spaces, leaving math, tables, number grids and blanks alone ----

export function collapseRepeatedSpaces(value: string): string {
  return showMoneyDollars(hideMoneyDollars(value).split("\n").map(line => {
    if (isTableOrGridLine(line)) return line.replace(/[ \t]+$/u, "");
    const indent = /^[ \t]*/.exec(line)![0];
    const body = line.slice(indent.length).split(MATH_SEGMENT).map((part, index) => index % 2 === 1 ? part
      // Keep intentional answer blanks such as "(     )" or "[   ]".
      : part.replace(/(\(\s+\)|\[\s+\])|[ \t]{2,}/g, (match, blank?: string) => blank ? match : " "))
      .join("");
    return (indent + body).replace(/[ \t]+$/u, "");
  }).join("\n"));
}

export const defaultQuestionNormalization = {
  // Styled maths characters from a PDF (𝑨, 𝟕) become normal ones (styled-math-symbols.ts), and ‚+‛ becomes “+” (pdf-quotes.ts).
  mathSymbols: true,
  vietnameseOptions: true,
  lineBreaks: true,
  // An expression or sequence inside its sentence moves to a line of its own (own-line-maths.ts).
  ownLineMaths: true,
  spacing: true,
  sharedFigure: true,
  duplicateFigures: true,
  dynamicFigures: true,
  // Raw `image:p1-image-4` markers a PDF import left in text or choices (source-image-markers.ts).
  sourceImageMarkers: true,
  // Applied before the other rules, with the quiz's asset list (invalid-image-references.ts).
  invalidImages: true,
};

export type QuestionNormalization = typeof defaultQuestionNormalization;

export function normalizeQuestionText(value: string, { lineWraps = true, spacing = true } = {}): string {
  let out = value;
  if (lineWraps) out = normalizeBlankLines(joinSoftLineWraps(out));
  if (spacing) out = collapseRepeatedSpaces(normalizePunctuationSpacing(out));
  return lineWraps || spacing ? out.trim() : out;
}

// ---- Unused images ----
function withoutUnusedImages(images: unknown[], texts: unknown[], choices: unknown[] = []): unknown[] {
  const localizedInline = texts.filter((text): text is string => typeof text === "string" && Boolean(text.trim()))
    .map(text => new Set(inlineImageAssetReferences(text).map(imageAssetPath)));
  // Choices are shared by every language, so an image a choice shows is never a prompt figure.
  const inChoices = new Set(choices.flatMap(choice => typeof choice !== "string" ? []
    : choice.startsWith("asset:") ? [imageAssetPath(choice)] : inlineImageAssetReferences(choice).map(imageAssetPath)));
  const seen = new Set<string>();
  return images.filter(image => {
    if (typeof image !== "string") return true;
    if (!image.trim()) return false;
    const key = image.startsWith("asset:") ? imageAssetPath(image) : image;
    // Keep the gallery copy if any localized prompt still relies on it.
    if (seen.has(key) || inChoices.has(key) || (localizedInline.length > 0 && localizedInline.every(inline => inline.has(key)))) return false;
    seen.add(key);
    return true;
  });
}

const isImageValue = (value: string) => value.startsWith("asset:") || value.startsWith("data:image/");

function normalizeTrailingFigure(next: ContestQuizQuestionRecord) {
  const prompts = (["text_en", "text_vn"] as const).filter(key => typeof next[key] === "string" && next[key].trim());
  const trailingSharedImage = /(?:\\)?\r?\n[ \t]*!\[[^\]\r\n]*\]\((asset:[^\s)]+)\)[ \t\r\n]*$/u;
  const matches = prompts.map(key => {
    const prompt = String(next[key]);
    return inlineImageAssetReferences(prompt).length === 1 ? trailingSharedImage.exec(prompt) : null;
  });
  const reference = matches.find(Boolean)?.[1];
  const assets = next.image_datas ?? [];
  // Every language follows the same rule: a language may end with the figure or
  // show no inline figure at all (it already relies on the gallery copy), so a
  // figure at the end of only the English text still moves to the gallery.
  if (reference && Array.isArray(assets) && assets.every(asset => asset === reference)
    && matches.every((match, index) => match
      ? match[1] === reference && match.index > 0
      : inlineImageAssetReferences(String(next[prompts[index]!])).length === 0)) {
    prompts.forEach((key, index) => {
      const match = matches[index];
      if (match) next[key] = String(next[key]).slice(0, match.index).trimEnd();
    });
    next.image_datas = [reference];
  }
}

export function normalizeQuestionDraft(record: ContestQuizQuestionRecord, rules = defaultQuestionNormalization): ContestQuizQuestionRecord {
  const next: ContestQuizQuestionRecord = structuredClone(rules.sourceImageMarkers ? resolveSourceImageMarkers(record).draft : record);
  if (rules.mathSymbols) {
    // Before the other rules, which look for normal letters and digits.
    for (const field of ["text_en", "text_vn", "answer", "explanation"] as const)
      if (next[field] !== undefined) (next as Record<string, unknown>)[field] = restorePdfQuotesIn(plainMathSymbolsIn(next[field]));
  }
  const text = (value: unknown, options?: { lineWraps?: boolean }) =>
    typeof value === "string" && !isImageValue(value) ? normalizeQuestionText(value, { lineWraps: rules.lineBreaks && options?.lineWraps !== false, spacing: rules.spacing }) : value;
  const choices = (next.answer as { choices?: Record<string, unknown> } | undefined)?.choices;
  if (rules.vietnameseOptions) {
    const printed = vietnameseChoicesInPrompt(next.text_vn, next.text_en, choices);
    if (Object.keys(printed).length) next.answer = { ...(next.answer as Record<string, unknown>), choices_vn: { ...printed, ...vietnameseChoicesOf(next.answer) } };
    next.text_vn = withoutVietnameseOptions(next.text_vn, next.text_en, choices) ?? next.text_vn;
  }
  next.text_en = text(next.text_en);
  next.text_vn = text(next.text_vn);
  if (rules.ownLineMaths) {
    if (typeof next.text_en === "string") next.text_en = ownLineText(next.text_en, "en");
    if (typeof next.text_vn === "string") next.text_vn = ownLineText(next.text_vn, "vi");
  }
  if (rules.sharedFigure) normalizeTrailingFigure(next);
  if (rules.duplicateFigures && Array.isArray(next.image_datas)) {
    const answerChoices = (next.answer as { choices?: unknown } | undefined)?.choices;
    const choiceValues = answerChoices && typeof answerChoices === "object" && !Array.isArray(answerChoices) ? Object.values(answerChoices) : [];
    const images = withoutUnusedImages(next.image_datas, [next.text_en, next.text_vn], choiceValues);
    if (images.length !== next.image_datas.length) next.image_datas = images;
  }
  if (next.explanation && typeof next.explanation === "object" && !Array.isArray(next.explanation)) {
    const explanation = { ...(next.explanation as Record<string, unknown>) };
    for (const key of ["en", "vi"] as const) if (key in explanation) explanation[key] = text(explanation[key]);
    if (rules.duplicateFigures && Array.isArray(explanation.images)) {
      const images = withoutUnusedImages(explanation.images, [explanation.en, explanation.vi]);
      if (images.length !== explanation.images.length) explanation.images = images;
    }
    next.explanation = explanation;
  }
  const answer = next.answer;
  if (answer && typeof answer === "object" && !Array.isArray(answer)) {
    const choiceText = (value: unknown) => {
      const next = text(value, { lineWraps: false });
      return rules.spacing && typeof next === "string" && !isImageValue(next) ? normalizeChoiceMarkdown(next) : next;
    };
    const vietnamese = Object.entries(vietnameseChoicesOf(answer));
    if (vietnamese.length) (answer as Record<string, unknown>).choices_vn = Object.fromEntries(vietnamese.map(([label, value]) => [label, choiceText(value)]));
    const choices = (answer as Record<string, unknown>).choices;
    if (choices && typeof choices === "object" && !Array.isArray(choices)) {
      (answer as Record<string, unknown>).choices = Object.fromEntries(Object.entries(choices as Record<string, unknown>)
        .map(([label, value]) => [label, choiceText(value)]));
    }
  }
  return next;
}
