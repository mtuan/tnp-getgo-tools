// A sequence or expression printed on a line of its own ("100 – 98 + 96 – … – 2") stays there: joined to the
// sentence before it, it wraps on a phone. Plain text or LaTeX, but no words and at least two terms.
const plainMath = (line: string) => line
  .replace(/\\underbrace\s*\{([^{}]*)\}\s*_\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "$1").replace(/\\mathbin\s*\{:\}/g, ":")
  .replace(/\\(?:[dt]?frac|sqrt)/g, " ")
  .replace(/\\(?:times|div|cdot|pm)(?![A-Za-z])/g, "×").replace(/\\(?:[lc]?dots|dotsc|dotsb)(?![A-Za-z])/g, "…")
  .replace(/\\(?:left|right|quad|qquad|[,;! ])/g, " ").replace(/[${}]/g, " ").replace(/\s+/g, " ").trim();
const EXPRESSION_TERM = /[\p{L}\p{N}\p{No})\]…_□]/u;
export function isExpressionLine(line: string): boolean {
  const math = plainMath(line);
  // Inside one formula, letters next to each other are a product ("xy"), not a word.
  const formula = /^\$[^$]+\$[.,;:?!]*$/u.test(line.trim());
  if (math.includes("\\") || (!formula && /\p{L}{2,}/u.test(math)) || !/\p{N}/u.test(math)) return false;
  const terms = math.split(/[+\-−–—×÷*/:,;]/u).filter(term => EXPRESSION_TERM.test(term)).length;
  return /[+−–—×÷*]|\s-\s|\d-\d|…|\.{3}/u.test(math) ? terms >= 2 : terms >= 3;
}
/** The line only carries on a formula that the line before it left unfinished. */
export const continuesExpression = (previous: string, line: string) => {
  const before = plainMath(previous), after = plainMath(line);
  return /[+\-−–—×÷*/=(]$|[\p{N}…][,;]$/u.test(before) || (/[\p{N})…]$/u.test(before) && /^[+\-−–—×÷*/=,]\s/u.test(after));
};
