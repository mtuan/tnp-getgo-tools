import { hideMoneyDollars, showMoneyDollars } from "../../../shared/domain/money-dollars.js";
import { isExpressionLine } from "./expression-line.js";

// Puts an expression or number sequence that shares a line with its sentence on a line of its own, so that it does
// not wrap in the middle on a small phone. Its length does not matter: a dynamic version can make short maths longer.
// Only spaces next to the maths become line breaks, and the "." or "," that ended its sentence goes away.

/** One break: the space after `lead` (and the one before `tail`, when the sentence goes on) becomes a new line. */
export interface OwnLineBreak { lead: string; maths: string; tail: string }

// LaTeX formulas and plain numbers, joined by commas, signs and dots. Plain letters are never part of it.
const PIECE = String.raw`(?:\$[^$\n]+\$|\d+(?:[.,]\d+)*[²³]?|[(\[][\d(]|[)\]]|\(\s*\)|_{2,}|…|⋯|\.{3}|(?:\. ){2}\.|\?)`;
const RUN = new RegExp(String.raw`(?<![\p{L}\p{N}$.,\-/:])(?:\$[^$\n]+\$|[(\[]*\d+)(?:\s*(?:[,;+\-−–×÷*/=·]|:(?=\s*\d)|${PIECE}))*`, "gu");
const LIST_OR_TABLE = /^\s*(?:[-*•·‣◦▪●∙]\s|\d+[.)]\s|[A-Ea-e][.)]\s|#{1,6}\s|\|)/;

/** The words that introduce maths to work on. Sizes, prices and values inside a story do not follow such words. */
const LEADS = {
  en: /(?:values? of|sum(?: of)?|results? of|product(?: of)?|difference(?: of)?|digits? of|remainder (?:of|when)|expressions?|calculate|evaluate|compute|simplify|find|work out|calculation|solve|(?:calculate|compute) (?:mentally|quickly)|numbers?:|following|below|sequence|pattern|series|equals?|what is|how much is|how big is)(?: (?:of|is|in|:))?\s*:?$/iu,
  vi: /(?:giá trị(?: của)?(?: biểu thức| phép tính)?|tổng(?: của)?|kết quả(?: của)?(?: phép tính)?|tích(?: của)?|hiệu(?: của)?|chữ số (?:hàng đơn vị|tận cùng)(?: của)?|biểu thức|phép tính|tính(?: nhanh| nhẩm| nhanh giá trị)?|số:|rút gọn|tìm|dãy(?: số)?(?: cách đều| tăng)?|quy luật|khi chia|sau(?: đây| là)?|dưới đây|số dư (?:của|khi))(?: (?:của|là|sau|sau đây|dưới đây|:))?\s*:?$/iu,
} as const;
const TAILS = {
  en: /^(?:(?:is|are|equals?|when|and what)\b|[\p{Lu}][\p{L}\p{N} ]{1,40}: \p{Lu})/u,
  // A word list such as "Value: Giá trị." sometimes lost its English half ("Giá trị.").
  vi: /^(?:(?:là|bằng|cho|khi|có|được|chia cho)(?=[\s:?]|$)|[\p{Lu}][\p{L}\p{N} ]{1,40}(?:: \p{Lu}|[.;:]?$))/u,
} as const;

/** "Find the unit digit of A if A = 3 × 3 × …": these words only lead to a letter that stands for an expression. */
const GIVEN = /(?:\bif|given that|known that|\blet|\bwith|biết(?: rằng)?|nếu|\bcho|\bvới)\s*:?$/iu;
const NAMED = /^\$?\s*\p{L}\s*=/u;

/** An expression to work out, or a sequence that goes on or misses a number; not a plain list such as "2, 3 and 5". */
function isLongMaths(maths: string, lead: string): boolean {
  if (!isExpressionLine(maths)) return false;
  const plain = maths.replace(/\\mathbin\s*\{:\}/g, ":").replace(/\\(?:times|div|cdot)(?![A-Za-z])/g, "×").replace(/\\(?:[lc]?dots)(?![A-Za-z])/g, "…").replace(/\\[A-Za-z]+/g, " ");
  // "A = 1 + 2 + 3" and "1 + 2 + 3 = ?" are expressions; other equations say something about the story.
  const sides = plain.replace(/[$\s]/g, "").replace(/^\p{L}=/u, "").replace(/=[?_…]*$/u, "");
  if (sides.includes("=")) return false;
  // "0,47" and "0{,}47" are one number.
  const numbers = plain.replace(/\{,\}/g, ",").match(/\d+(?:[.,]\d+)*/g)?.length ?? 0;
  if (/[+×÷*−–]|\s-\s|\d\s*:\s*\d/u.test(plain) && !/\d\s*[,;]\s/u.test(plain))
    // Two numbers count only when they are long, such as 111,111 × 111,111.
    return numbers >= 3 || numbers === 2 && plain.replace(/[${}]/g, "").replace(/\s+/g, " ").trim().length >= 14;
  return numbers >= 4 && (/…|⋯|\.{3}|\. \. \.|\?|_{2}|\(\s*\)/u.test(plain) || /(?:sequence|pattern|series|following numbers|numbers below|numbers?:|số(?: sau)?:|dãy(?: số)?(?: sau| sau đây| dưới đây)?|quy luật)\s*:?$/iu.test(lead));
}

export function ownLineBreaks(text: string, language: "en" | "vi"): OwnLineBreak[] {
  const breaks: OwnLineBreak[] = [];
  const lines = hideMoneyDollars(text).split("\n");
  for (const [index, line] of lines.entries()) {
    if (LIST_OR_TABLE.test(line)) continue;
    let from = 0;
    for (const match of line.matchAll(RUN)) {
      const maths = match[0].replace(/[\s,;]+$/u, "").replace(/(?<![.\s…⋯=,])\?$/u, "");
      const lead = line.slice(from, match.index);
      const rest = line.slice(match.index + maths.length);
      const [, ending = "", after = ""] = /^([\s.,;:?!]*)(.*)$/u.exec(rest)!;
      const sentenceEnds = !after || after === ")" || /[.?!]\s*$/u.test(ending) && /\s$/u.test(ending);
      if (!/\s$/u.test(lead) || !(LEADS[language].test(lead.trimEnd()) || GIVEN.test(lead.trimEnd()) && NAMED.test(maths)) || !isLongMaths(maths, lead.trimEnd())) continue;
      if (!sentenceEnds && !(/^\s+$/u.test(ending) && TAILS[language].test(after))) continue;
      // The maths goes on after signs that are not understood here, or on the next line.
      if (/^\s*[+\-−–×÷*=]/u.test(after || (lines[index + 1] ?? ""))) continue;
      breaks.push({ lead: showMoneyDollars(lead.trimEnd()), maths: showMoneyDollars(maths + ending.trimEnd()), tail: after === ")" ? "" : showMoneyDollars(after) });
      from = match.index + maths.length + ending.length;
    }
  }
  return breaks;
}

export function withOwnLineMaths(text: string, breaks: readonly OwnLineBreak[]): string {
  let out = text;
  for (const { lead, maths, tail } of breaks) {
    const start = out.indexOf(`${lead} `);
    const at = start < 0 ? -1 : out.indexOf(maths, start + lead.length);
    if (at < 0 || out.slice(start + lead.length, at).trim()) return text;
    const end = at + maths.length;
    out = `${out.slice(0, start + lead.length)}\n${out.slice(at, end)}${tail ? `\n${out.slice(end).trimStart()}` : out.slice(end)}`;
  }
  return out;
}

/** A full stop, comma or semicolon that ends the line, also inside the formula; not the last dot of "..." or a LaTeX space. */
const ENDING = /(?<![.\s\\])\s*[.,;](?=\s*\$?\s*$)/u;

/** Maths on a line of its own needs no "." after it. A "?" stays, because it asks the question. */
export function withoutMathsEndings(text: string): string {
  const lines = text.split("\n");
  return lines.map((line, index) => {
    const previous = lines[index - 1]?.trim();
    // Only after the words that lead to it, and not when the next line carries on with more maths.
    if (!previous || /[.?!;|]$/u.test(previous) || isExpressionLine(previous) || LIST_OR_TABLE.test(line)) return line;
    if (!isExpressionLine(line) || isExpressionLine(lines[index + 1] ?? "") || /^\s*[+\-−–×÷*=]/u.test(lines[index + 1] ?? "")) return line;
    return line.replace(ENDING, "");
  }).join("\n");
}

/** The question text with its maths on lines of their own. */
export function ownLineText(text: string, language: "en" | "vi"): string {
  return withoutMathsEndings(withOwnLineMaths(text, ownLineBreaks(text, language)));
}

export function ownLineBreaksOf(text: { en?: unknown; vi?: unknown } | undefined): { en: OwnLineBreak[]; vi: OwnLineBreak[] } {
  const find = (language: "en" | "vi") => {
    const value = text?.[language];
    return typeof value === "string" ? ownLineBreaks(value, language) : [];
  };
  return { en: find("en"), vi: find("vi") };
}
