import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";
import type { DynamicStaticQuestionChange, QuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";

/** The rule every AI edit follows for the question text. The checks below enforce it. */
export const questionTextRule = "The question text is fixed content, in every language. You may only change its format: LaTeX for existing math, missing or extra spaces, line breaks, Markdown tables or lists, and inline images. Never change its content: do not add, remove, replace, reorder, rephrase or translate words, numbers, symbols or instructions, not even to explain a changed image, label or answer format. This overrides every other instruction, including a request to reword. If the text looks wrong, keep it and say so in the reply.";

const symbols: Record<string, string> = {
  times: "×", div: "÷", cdot: "·", pm: "±", le: "≤", leq: "≤", leqslant: "≤", ge: "≥", geq: "≥", geqslant: "≥",
  ne: "≠", neq: "≠", lt: "<", gt: ">", approx: "≈", sqrt: "√", circ: "°", degree: "°", angle: "∠", triangle: "△", square: "□",
  pi: "π", alpha: "α", beta: "β", gamma: "γ", theta: "θ", infty: "∞", parallel: "∥", perp: "⊥", in: "∈", cup: "∪", cap: "∩",
  ldots: "…", dots: "…", cdots: "…", rightarrow: "→", to: "→", star: "★", mid: "|", vert: "|",
};
/** Read only in a LaTeX conversion, which may also typeset these. */
const latexSymbols: Record<string, string> = {
  subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇", notin: "∉", emptyset: "∅", varnothing: "∅", sum: "∑", prod: "∏", int: "∫",
  Delta: "Δ", delta: "δ", lambda: "λ", mu: "μ", sigma: "σ", phi: "φ", varphi: "φ", omega: "ω", Omega: "Ω",
  oplus: "⊕", bigoplus: "⊕", ominus: "⊖", otimes: "⊗", bigotimes: "⊗", odot: "⊙", bigodot: "⊙", oslash: "⊘",
  lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", cong: "≅", sim: "∼", equiv: "≡", lvert: "|", rvert: "|", lbrace: "\\{", rbrace: "\\}",
  leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", prime: "'", ast: "×", colon: ":", bullet: "•", blacksquare: "■", bigstar: "★", bigcirc: "○",
};
const functionNames = /\\(sin|cos|tan|cot|log|ln|lim|gcd|max|min)(?![A-Za-z])/g;
const latexLayout = /\\(?:begin|end)\s*\{(?:aligned|align\*?|gathered|gather\*?|split|array)\}(?:\s*\{[lcr|\s]*\})?|\\[bB]igg?[lrm]?(?![A-Za-z])|\\hspace\s*\{[^{}]*\}/g;

/** An underline over nothing but space, such as \underline{\qquad} or \underline{\phantom{00}}: the blank ____ to fill in. */
const latexBlank = /\\underline\s*\{(?:\s|~|\\q?quad(?![A-Za-z])|\\[,;:! ]|\\h(?:space|phantom)\s*\{[^{}]*\}|\\phantom\s*\{(?:[^{}]|\{[^{}]*\})*\})+\}/g;

const layoutCommands = /\\(?:left|right|displaystyle|textstyle|limits|quad|qquad|text|textbf|textit|mathrm|mathbf|mathit|operatorname|boxed|hline)(?![A-Za-z])/g;

/** (a + b)/c keeps its brackets when it is read from \frac{a + b}{c}. */
const fraction = (_match: string, top: string, bottom: string) => {
  const side = (value: string) => /[+\-−×÷]|\\(?:times|div|cdot)/.test(value.trim().replace(/^[-−]/, "")) ? `(${value})` : value;
  return ` ${side(top)}/${side(bottom)}`;
};

function plainMath(source: string, latex = false): string {
  let value = (latex ? source.replace(latexBlank, " \\_ ").replace(latexLayout, " ").replace(functionNames, " $1") : source).replace(/^(?:\$\$?|\\\(|\\\[)|(?:\$\$?|\\\)|\\\])$/g, "").replace(/\{,\}/g, ",");
  for (let previous = ""; previous !== value;) {
    previous = value;
    value = value.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, fraction).replace(/\\[dt]?frac\s*(\d)\s*(\d)/g, " $1/$2");
    // Inner groups such as x^{2} are opened so that an outer \frac can be read next.
    value = value.replace(/(?<!\\)([_^])\s*\{([^{}]*)\}/g, "$2").replace(/\\(?:text|textbf|textit|mathrm|mathbf|mathit|boxed)\s*\{([^{}]*)\}/g, "$1");
  }
  return value.replace(layoutCommands, " ").replace(/\\([A-Za-z]+)/g, (command, name: string) => symbols[name] ?? (latex ? latexSymbols[name] : undefined) ?? command)
    .replace(/\\[,;:! ]|\\\\|~/g, " ").replace(/(?<!\\)[{}_^&]/g, "").replace(/\\([{}%$#&_|])/g, "$1");
}

/**
 * The question's words, numbers and symbols, without the markup, images and spacing that an edit may change. `latex`
 * also evens out notation that a LaTeX conversion may present in another way, such as a longer row of dots.
 */
export function questionTextContent(source: string, latex = false): string {
  let text = "";
  let position = 0;
  for (const { start, end } of mathTextSourceRanges(source)) {
    text += source.slice(position, start) + plainMath(source.slice(start, end), latex);
    position = end;
  }
  const plain = (text + source.slice(position))
    .replace(/!\[[^\]\r\n]*\]\((?:asset:|data:)[^\s)]+\)/g, " ")
    .replace(/<!--[\s\S]*?-->|<br\s*\/?>/gi, " ")
    .replace(/^[ \t]*\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*$/gm, " ")
    .replace(/^[ \t]*\|.*\|[ \t]*$/gm, row => row.replace(/(?<!\\)\|/g, " "))
    .replace(/^[ \t]*[-*•][ \t]+/gm, "")
    .replace(/\*\*/g, "").replace(/(?<=[\p{L}\d)])[_^](?=[\p{L}\d(])/gu, "").replace(/\\([$|*_])/g, "$1")
    .replace(/(?=[¼-¾⅐-⅞])/g, " ").normalize("NFKC")
    .replace(/[‘’′]/g, "'").replace(/[“”]/g, "\"").replace(/[‐-―−]/g, "-").replace(/⁄/g, "/")
    .replace(/\.\s?\.\s?\./g, "…")
    .replace(/(?<=\d)\s*[xX]\s*(?=\d)/g, "×").replace(/√\s*\(([^()]*)\)/g, "√$1")
    // Spaces are format, except the one that keeps two numbers apart.
    .replace(/(\d)\s+(?=\d)/g, "$1\u0000").replace(/\s+/g, "").replace(/\u0000/g, " ");
  // PDFs store look-alikes of the operators that LaTeX typesets: ∗ is \ast, ∶ a colon, ⋅ and ∙ \cdot, ∘ \circ, ⨁ \oplus.
  // ∆ABC, ΔABC and \triangle ABC look the same. Brackets around a whole side of a fraction ([a + b]/[c]) may be of any
  // kind, because \frac shows none.
  return latex ? plain.replace(/⨁/g, "⊕").replace(/⨂/g, "⊗").replace(/⨀/g, "⊙").replace(/[∆Δ]/g, "△")
    .replace(/\[([^[\]]*)\](?=\/)/g, "($1)").replace(/(?<=\/)\[([^[\]]*)\]/g, "($1)")
    .replace(/∗/g, "*").replace(/∶/g, ":").replace(/[⋅∙]/g, "·").replace(/∘/g, "°").replace(/⋯/g, "…").replace(/\.*…[.…]*/g, "…").replace(/∛/g, "√[3]").replace(/∜/g, "√[4]").replace(/\*/g, "×").replace(/_{2,}/g, "_") : plain;
}

/** True when two versions of a question text differ in format only. */
export function sameQuestionContent(original: string, updated: string): boolean {
  return original === updated || questionTextContent(original) === questionTextContent(updated);
}

export const textOf = (value: unknown) => Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : "";

type Revision = NonNullable<StaticQuestionAnswerResult["revision"]>;

/** Undoes content changes an AI revision made to the question text. A language that was empty may be filled in. */
export function keepQuestionText(question: QuizQuestionRecord, revision: Revision): { revision: Revision; kept: boolean } {
  let kept = false;
  const resolve = (original: unknown, updated: string) => {
    const text = textOf(original);
    if (!text.trim() || sameQuestionContent(text, updated)) return updated;
    kept = true;
    return text;
  };
  const textEn = resolve(question.text_en, revision.textEn);
  const textVi = resolve(question.text_vn, revision.textVi);
  return { revision: { ...revision, textEn, textVi }, kept };
}

/** Drops the question text patches of a dynamic conversation when any of them changes content. */
export function keepPatchedQuestionText(question: QuizQuestionRecord, changes: DynamicStaticQuestionChange[]): { changes: DynamicStaticQuestionChange[]; kept: boolean } {
  const isText = (change: DynamicStaticQuestionChange) => /^\/text_(?:en|vn)(?:\/|$)/.test(change.path);
  const kept = changes.some(change => {
    if (!isText(change)) return false;
    const [, field, index] = change.path.split("/");
    const stored = question[field as "text_en" | "text_vn"] as unknown;
    const original = textOf(index === undefined ? stored : Array.isArray(stored) ? stored[Number(index)] : undefined);
    return Boolean(original.trim()) && (change.operation === "remove" || !sameQuestionContent(original, textOf(change.value)));
  });
  return { changes: kept ? changes.filter(change => !isText(change)) : changes, kept };
}

export function questionTextKeptNote(locale: unknown): string {
  return locale === "vi" ? "Đề bài được giữ nguyên: AI chỉ được sửa định dạng, không được sửa nội dung đề."
    : "The question text was kept: AI may fix its format but not change its content.";
}
