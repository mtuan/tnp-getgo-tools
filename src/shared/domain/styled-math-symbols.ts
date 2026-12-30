// PDFs set in Cambria Math store styled maths as separate characters: 𝑨 (U+1D468) instead of A, 𝟕 (U+1D7D5) instead of 7.
// They look the same as normal text but break search, answer matching and LaTeX, so they become the normal character.

// Every bold, italic, script, Fraktur, sans-serif and monospace letter (Latin, Greek, dotless i and j) and digit.
// Unicode keeps some of them outside the main block: ℎ is the italic h, ℬ the script B, ℭ the Fraktur C.
// Left alone because the style has a meaning: double-struck characters (ℝ, ℕ, 𝔸, 𝟙), ℜ and ℑ, ℓ and ℘.
const STYLED = "\\u{1D400}-\\u{1D537}\\u{1D56C}-\\u{1D7D7}\\u{1D7E2}-\\u{1D7FF}ℎℬℰℱℋℐℒℳℛℯℊℴℭℌℨ";
const styled = new RegExp(`[${STYLED}]`, "u");
const command = (backslash: string) => new RegExp(`(asset:[^\\s)]+)|(${backslash}[A-Za-z]+)?([${STYLED}]+)`, "gu");
const inText = command("\\\\"), inCode = command("\\\\\\\\");

const replace = (value: string, pattern: RegExp) => value.replace(pattern, (match, asset?: string, latex?: string, symbols?: string) => {
  if (asset || !symbols) return match;
  const plain = symbols.normalize("NFKC");
  // `\times𝑎` needs a space, or it becomes the unknown command `\timesa`.
  return latex ? `${latex}${/^\p{L}/u.test(plain) ? " " : ""}${plain}` : plain;
});

export const hasStyledMathSymbols = (value: unknown): boolean => typeof value === "string" ? styled.test(value)
  : Boolean(value) && typeof value === "object" && Object.values(value as object).some(hasStyledMathSymbols);

export const plainMathSymbols = (value: string): string => styled.test(value) ? replace(value, inText) : value;

const plainCodePoint = (code: number) => {
  const symbol = code <= 0x10FFFF ? String.fromCodePoint(code) : "";
  return styled.test(symbol) ? symbol.normalize("NFKC") : undefined;
};
const plainNumber = (match: string, before: string, literal: string) => {
  const plain = plainCodePoint(Number(literal));
  return plain ? `${before}0x${plain.codePointAt(0)!.toString(16)}` : match;
};

/**
 * The same for TypeScript source, where a LaTeX command is written with two backslashes and `\n` is a line break.
 * Code also builds the characters: `String.fromCodePoint(0x1d7ce + digit)` counts from the bold 0. Each style keeps
 * its letters and digits in order, so counting from the normal 0 gives the normal digit.
 */
export const plainMathSymbolsInCode = (source: string): string => replace(source
  .replace(/\\u\{([\da-f]{5})\}/gi, (match, code: string) => plainCodePoint(parseInt(code, 16)) ?? match)
  .replace(/\\u(d835)\\u(d[c-f][\da-f]{2})/gi, (match, high: string, low: string) =>
    plainCodePoint((parseInt(high, 16) - 0xD800) * 0x400 + parseInt(low, 16) - 0xDC00 + 0x10000) ?? match)
  .replace(/()\b(0x1d[4-7][\da-f]{2})\b/gi, plainNumber)
  .replace(/(fromCodePoint\(\s*)(1\d{5})\b/g, plainNumber), inCode);

/** Every string inside a value, such as an answer with its choices. */
export function plainMathSymbolsIn<T>(value: T): T {
  if (typeof value === "string") return plainMathSymbols(value) as T;
  if (Array.isArray(value)) return value.map(plainMathSymbolsIn) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plainMathSymbolsIn(item)])) as T;
  return value;
}

const literalCode = (source: string) => source.match(/0x1d[4-7][\da-f]{2}\b|\\u\{1d[4-7][\da-f]{2}\}|\\ud835|fromCodePoint\(\s*1\d{5}\b/gi) ?? [];
/** True when code turns normal characters into styled ones, such as `String.fromCodePoint(0x1d7ce + digit)`. */
export const buildsStyledMathSymbols = (source: string): boolean =>
  literalCode(source).some(literal => plainMathSymbolsInCode(literal) !== literal);

const NAME = "[A-Za-z_$][\\w$]*";
/**
 * Removes that code instead of leaving helpers that no longer do anything: `bold(target)` becomes `target`.
 * Callers must check that the code still renders the same question.
 */
export function withoutStyledMathCode(source: string): string {
  if (!buildsStyledMathSymbols(source)) return plainMathSymbolsInCode(source);
  // `digit => String.fromCodePoint(0x30 + Number(digit))` returns the digit it was given.
  const sameDigit = `\\(?\\s*(${NAME})(?:\\s*:\\s*string)?\\s*\\)?\\s*=>\\s*String\\.fromCodePoint\\(\\s*0x30\\s*\\+\\s*Number\\(\\s*\\1\\s*\\)\\s*,?\\s*\\)\\s*,?\\s*`;
  let code = plainMathSymbolsInCode(source)
    .replace(/^[ \t]*\/\/.*\bU\+1D[4-7][\dA-F]{2}\b.*\n/gim, "")
    .replace(new RegExp(`\\s*\\.replace\\(\\s*/(?:\\\\d|\\[0-9\\])/g\\s*,\\s*${sameDigit}\\)`, "g"), "")
    .replace(new RegExp(`\\[\\.\\.\\.(String\\(${NAME}\\))\\]\\s*\\.map\\(\\s*${sameDigit.replace("\\1", "\\2")}\\)\\s*\\.join\\((?:''|"")\\)`, "g"), "$1");
  // A helper that is left with only String(value), then a variable that is only String(name).
  for (const [, line, name] of [...code.matchAll(new RegExp(`(^[ \\t]*const (${NAME}) = \\(?(${NAME})(?:\\s*:\\s*[\\w |]+)?\\)?\\s*=>\\s*String\\(\\3\\);?[ \\t]*\\n)`, "gm"))])
    code = code.replace(line!, "").replace(new RegExp(`(?<![\\w$.])${name!.replace(/\$/g, "\\$&")}\\(`, "g"), "String(");
  for (const [, line, name, value] of [...code.matchAll(new RegExp(`(^[ \\t]*const (${NAME}) = String\\((${NAME})\\);?[ \\t]*\\n)`, "gm"))]) {
    const rest = code.replace(line!, ""), use = "${" + name + "}";
    // Only variables that this code used to restyle: every use is a plain `${name}` in a text.
    const uses = rest.match(new RegExp(`(?<![\\w$])${name!.replace(/\$/g, "\\$&")}(?![\\w$])`, "g"))?.length ?? 0;
    if (/^(?:bold|italic|styled)/i.test(name!) && uses === rest.split(use).length - 1) code = rest.replaceAll(use, "${" + value + "}");
  }
  return code.replace(new RegExp(`\\$\\{String\\((${NAME})\\)\\}`, "g"), "${$1}")
    // Letters counted from A are still needed; only the helper's name is wrong now.
    .replace(/\b(?:italic|bold)(?=\(|\s*=\s*\(\w+(?:\s*:\s*number)?\)\s*=>\s*String\.fromCodePoint\(\s*0x[46]1\b)/g, "letterAt");
}
