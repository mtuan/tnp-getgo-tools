import ts from "typescript";
import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";

export interface SpacingOptions {
  /** Vietnamese writes 2.5 as "2,5", so a lone "2,5" is never taken for a list there. */
  decimalComma?: boolean;
  /** Tight pairs such as "2,4" known to be list items, from the English text or the answer choices. */
  listPairs?: ReadonlySet<string>;
  /** Generator text, where one character stands for each `${...}`. The caller compares the rendered result. */
  template?: boolean;
}

export interface SpacingResult {
  text: string;
  /** Tight pairs that were split as list items. */
  listPairs: string[];
  /** Places that look uneven but can be read in more than one way; they are not changed. */
  unclear: string[];
}

const TOKEN_START = 0x100000;
const TOKEN = "[\\u{F0000}-\\u{10FFFD}]";
/** Stands for one `${...}` of a generator template; see `respaceGenerator`. */
const HOLE_START = 0xf0000;
const HOLE = "[\\u{F0000}-\\u{FFFFD}]";
/** Parts whose inner spacing is never touched: tokens, links, tags, code and addresses. */
const PROTECTED = /#[a-z][\w-]*:\{[^\n]*?\}#|!?\[[^\]\n]*\]\([^)\n]*\)|<\/?[a-z][^>\n]*>|`[^`\n]*`|https?:\/\/\S+/giu;

/** Swaps formulas and other protected parts for one character each, so that no rule can change them. */
function hideProtected(text: string) {
  const hidden: string[] = [];
  const hide = (part: string) => String.fromCodePoint(TOKEN_START + hidden.push(part) - 1);
  let result = "";
  let position = 0;
  for (const { start, end } of mathTextSourceRanges(text)) {
    const source = text.slice(start, end);
    // "$1, 3, 5,$ or $9$" can be read as the formula "$ or $"; that is not an item of the list.
    result += text.slice(position, start) + (/^\$\s/.test(source) ? source : hide(source));
    position = end;
  }
  result += text.slice(position);
  result = result.replace(PROTECTED, hide);
  const tokens = /[\u{100000}-\u{10FFFD}]/gu;
  const show = (value: string): string => {
    let shown = value;
    while (shown.search(tokens) >= 0) shown = shown.replace(tokens, token => hidden[token.codePointAt(0)! - TOKEN_START]!);
    return shown;
  };
  return { text: result, show };
}

const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const PAIR = /^\d+,\d+$/;
/** Characters that can start an item after a comma. */
const ITEM_START = new RegExp(`^(?:[\\p{L}\\p{N}(\\[{“‘…⋯_]|\\$\\d|\\.{3}|\\?(?=\\s*,)|[-−+]\\d|${TOKEN})`, "u");
const BLANK_OR_BOX = /[_\p{So}\p{Sm}?*]/u;

/**
 * Words that never end a phrase. A comma or full stop after one stands where a formula was lost, and "dấu ?" names the
 * sign itself, so neither is a spacing mistake.
 */
const OPEN_WORD = /(?:^|[^\p{L}])(?:of|is|that|find|where|when|from|to|in|and|set|given|angle|triangle|integer|by|mark|on|là|cho|rằng|của|trị|hợp|tính|hãy|bằng|tìm|trong|giác|và|dấu|với|tại|trên|biết|đậm|nguyên|as|dạng|đó|take)$/iu;
const opensGap = (before: string) => /[ \t]{2}$/.test(before) || /(?:[,=<+√⏟]|(?<!\.)\.)\s*$/.test(before) || /\. \.\s*$/.test(before)
  || !before.trim() || OPEN_WORD.test(before.trimEnd());

/** Spaces in a comma-separated list: "1, 2,4 ,7" becomes "1, 2, 4, 7". */
function spaceCommas(line: string, options: SpacingOptions, listPairs: string[], unclear: string[]): string {
  // Splitting one pair can show that the next one is in the same list: "1, 2,4, 7,11".
  const once = spaceCommasOnce(line, options, listPairs, unclear);
  return once === line ? line : spaceCommas(once, options, listPairs, []);
}

function spaceCommasOnce(line: string, options: SpacingOptions, listPairs: string[], unclear: string[]): string {
  // Digits and commas written without spaces, such as "2,4", "1,000" or "12,362,135,28,94".
  const splitNumbers = line.replace(/(\d{1,2}:[ ]?\d{2}),(?=\d{1,2}:)/g, "$1, ").replace(/(?<![\d.,])\d[\d.]*(?:,\d[\d.]*)+/g, (token, offset: number) => {
    const number = token.replace(/\.+$/, "");
    const rest = token.slice(number.length);
    const split = () => number.replaceAll(",", ", ") + rest;
    const before = line.slice(0, offset);
    const after = line.slice(offset + token.length);
    // A plain whole number next to it in the same list: "1, 2,4, 7".
    const inList = /(?:^|[^\d.,])\d+\s*,\s*$|[)_?]\s*,\s*$/.test(before)
      || (!rest && /^\s*,\s*(?:\d+(?![\d.]*,\d|\.\d)|[…⋯(_?]|\.{3})|^ (?:and|or|&) \d+(?![\d.]*[.,]\d)/.test(after));
    if (THOUSANDS.test(number)) {
      if (inList && /(?:^|[^\d,.])\d{1,3}\s*,\s*$/.test(before)) unclear.push(token);
      return token;
    }
    if (!PAIR.test(number)) {
      const parts = number.split(",");
      const plain = parts.every(part => /^\d+(?:\.\d+)?$/.test(part));
      if (plain && parts.length > 2 && !(options.decimalComma && number.includes("."))) return split();
      if (plain && !options.decimalComma) return split();
      if (options.listPairs?.has(number)) return split();
      if (!options.decimalComma) unclear.push(token);
      return token;
    }
    if (options.listPairs?.has(number) || (!options.decimalComma && inList && !/,0\d/.test(number))) {
      listPairs.push(number);
      return split();
    }
    if (inList && !options.decimalComma) unclear.push(token);
    return token;
  });
  return splitNumbers
    // A space before a comma. Between two digits this is still a list, never a decimal.
    .replace(/(?<=\S)[ \t]+,(?=(.?))/gu, (match, next: string, offset: number, whole: string) =>
      opensGap(whole.slice(0, offset) + match.slice(0, -1).slice(1)) || opensGap(whole.slice(0, offset)) ? match
        : /\d/.test(next) ? ", " : ",")
    .replace(/,(?=\S)/gu, (match, offset: number, whole: string) => {
      const rest = whole.slice(offset + 1);
      const previous = Array.from(whole.slice(Math.max(0, offset - 2), offset)).at(-1) ?? "";
      if (!previous || /[\s\\,]/.test(previous) || !ITEM_START.test(rest) || (/\d/.test(previous) && /^\d/.test(rest))) return match;
      // Vietnamese repeating decimals, "0,(3)", and decimals with letters for digits.
      if (options.decimalComma && ((/\d/.test(previous) && /^\(\d+\)/.test(rest)) || /\u0305$/.test(whole.slice(0, offset)))) return match;
      // "1,_" can be a number with a missing digit.
      if ((BLANK_OR_BOX.test(previous) && /^\d/.test(rest)) || (/\d/.test(previous) && /^_/.test(rest))) {
        // "45, 53,___, 60" can only be a list.
        if (/\d,[ \t]+\d+$/.test(whole.slice(0, offset)) && /^_+\s*(?:,|$)/.test(rest)) return ", ";
        if (/, /.test(whole)) unclear.push(whole.slice(Math.max(0, offset - 6), offset + 7));
        return match;
      }
      return ", ";
    });
}

/** Digits, brackets, sub/superscripts and mathematical letters; ordinary letters only count next to "=". */
const OPERAND = "\\d)\\p{No}\\u{1D400}-\\u{1D7FF}…⋯";

/** Not after the label of a part, where a sign belongs to its number: "b) −1/9". */
const NOT_LABEL = "(?<!(?:^|[\\s;(])[A-Za-z]\\))";

/** One space on both sides of an operator that has a space on one side only, or that is tight in a spaced line. */
function spaceOperators(line: string, template: boolean): string {
  const token = template ? `|${HOLE}` : "";
  let result = line;
  for (const sign of ["\\+", "=", "×", "÷", "≠", "≤", "≥", "<", ">", "[⊗⊕⊙⊖]"]) {
    // "<6>" is a notation, not a comparison.
    if (/[<>]/.test(sign) && /<[^\s<>]+>/.test(result)) continue;
    const letters = /[=≠≤≥<>]/.test(sign) ? "\\p{L}\\p{M}" : "";
    const left = `(?:[${OPERAND}${letters}]${token})${NOT_LABEL}`;
    const right = `(?:[${OPERAND.replace(")", "(")}_${letters}]${token})`;
    result = result
      .replace(new RegExp(`(?<=${left}) (${sign})(?=${right})`, "gu"), " $1 ")
      .replace(new RegExp(`(?<=${left})(${sign}) (?=${right})`, "gu"), " $1 ");
    if (new RegExp(`${left} ${sign} ${right}`, "u").test(result))
      result = result.replace(new RegExp(`(?<=${left})(${sign})(?=${right})`, "gu"), " $1 ");
  }
  return result.split(/(?<=, )/).map(piece => spaceMinus(piece, template ? HOLE.slice(1, -1) : "")).join("");
}

/** A minus is only a subtraction for sure inside a longer calculation: "120 ÷ 5 -120 ÷ 10", not "3, -5". */
function spaceMinus(part: string, holes: string): string {
  if (!/ [+×÷=⊗⊕] /.test(part)) return part;
  const left = `(?<=[${OPERAND}${holes}])${NOT_LABEL}`;
  const right = `(?=[${OPERAND.replace(")", "(")}√${holes}])`;
  const spaced = part
    .replace(new RegExp(`${left} ?− ?${right}`, "gu"), " − ")
    .replace(/(?<=\| )−(?=\|)/g, "− ")
    .replace(/(?<=[\d)]) -(?=\d)/g, " - ");
  return / [+×÷] /.test(part) ? spaced.replace(/(?<![-\d]\d*)(\d+)-(?=\d+(?![-\d]))/g, "$1 - ") : spaced;
}

/** Spaces between words and around the punctuation of a sentence. */
function spaceSentences(line: string, template: boolean): string {
  const text = template ? line
    .replace(new RegExp(`(?<=${HOLE})[ \\t]+([.?])(?=$|[ \\t]+(?:\\p{Lu}|${HOLE}))`, "gu"), "$1")
    .replace(new RegExp(`(?<=${HOLE})[ \\t]{2}(?=\\p{L})|(?<=\\p{L}{2})[ \\t]{2}(?=${HOLE})`, "gu"), " ") : line;
  return text
    .replace(/(?<=[\p{L}\p{N})]{2})[ \t]+([;.?!])(?=$|[ \t]+["“(]?\p{Lu})/gu, (match, sign: string, offset: number, whole: string) =>
      opensGap(whole.slice(0, offset)) || (/\p{N}|\)/u.test(whole[offset - 1]!) && sign !== ".") ? match : sign)
    .replace(/(?<=\p{L}{3})[ \t]+:$/u, ":")
    .replace(/(?<=[\p{Ll})]{2})([.?!;])(?=\p{Lu}\p{Ll})/gu, "$1 ")
    .replace(/(?<=\p{L}[.,;:?!]?)[ \t]{2}(?=[\p{L}(])|(?<=\p{L}{2})[ \t]{2}(?=\d)/gu, " ");
}

function normalizeLine(line: string, options: SpacingOptions, listPairs: string[], unclear: string[], keepEnd: boolean): string {
  if (!line.trim()) return line;
  const indent = /^[ \t]*/.exec(line)![0];
  const content = keepEnd ? line.slice(indent.length) : line.slice(indent.length).replace(/[ \t]+$/, "");
  const marker = /^[-*•](?:[ \t]{2,})(?=\S)/.exec(content);
  const body = marker ? `${content[0]} ${content.slice(marker[0].length)}` : content;
  let result = spaceOperators(spaceCommas(body, options, listPairs, unclear), options.template === true);
  // Columns drawn with spaces and Markdown tables keep their alignment.
  if (!/\S[ \t]{3,}\S.*\S[ \t]{2,}\S/.test(result) && !result.startsWith("|")) result = spaceSentences(result, options.template === true);
  return indent + result;
}

/**
 * Makes the spacing of question content even: lists, operators and punctuation. Only spaces are added or removed.
 * Formulas keep their source, because the spaces inside them are not drawn.
 */
export function normalizeSpacing(text: string, options: SpacingOptions = {}): SpacingResult {
  const { text: visible, show } = hideProtected(text);
  const listPairs: string[] = [];
  const unclear: string[] = [];
  let fenced = false;
  const result = visible.split("\n").map((line, index, all) => {
    if (/^\s*```/.test(line)) fenced = !fenced;
    return fenced ? line : normalizeLine(line, options, listPairs, unclear, options.template === true && index === all.length - 1);
  }).join("\n");
  const shown = show(result);
  if (shown.replace(/\s+/g, "") !== text.replace(/\s+/g, "")) throw new Error("Spacing changed more than spaces.");
  return { text: shown, listPairs, unclear: unclear.map(show) };
}

/**
 * Applies the same rules to the text literals of generator source. With `joins`, `.join(',')` and `.join(' , ')` also become
 * `.join(', ')`. The result can differ from what Static needs, so it has to be rendered and compared before use.
 */
export function respaceGenerator(source: string, listPairs: ReadonlySet<string>, joins: boolean): string {
  const file = ts.createSourceFile("generator.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node) && !ts.isTemplateExpression(node)) return;
    const start = node.getStart(file) + 1;
    const end = node.getEnd() - 1;
    const isJoin = ts.isCallExpression(node.parent) && ts.isPropertyAccessExpression(node.parent.expression) && node.parent.expression.name.text === "join";
    if (isJoin) {
      if (joins && source.slice(start, end).trim() === ",") edits.push({ start, end, text: ", " });
      return;
    }
    const parts = ts.isTemplateExpression(node) ? [node.head, ...node.templateSpans.map(span => span.literal)] : [];
    let text = "";
    let position = start;
    parts.slice(0, -1).forEach((part, index) => {
      text += source.slice(position, part.getEnd() - 2) + String.fromCodePoint(HOLE_START + index);
      position = parts[index + 1]!.getStart(file) + 1;
    });
    text += source.slice(position, end);
    const spaced = normalizeSpacing(text, { listPairs, template: true }).text;
    if (spaced === text) return;
    // Write back only the text between the holes, so that literals nested inside `${...}` keep their own edits.
    const pieces = spaced.split(new RegExp(HOLE, "u"));
    if (!parts.length) edits.push({ start, end, text: pieces[0]! });
    parts.forEach((part, index) => edits.push({
      start: part.getStart(file) + 1, end: part.getEnd() - (index === parts.length - 1 ? 1 : 2), text: pieces[index]!,
    }));
  };
  visit(file);
  return edits.sort((a, b) => b.start - a.start)
    .reduce((result, edit) => result.slice(0, edit.start) + edit.text + result.slice(edit.end), source);
}

export interface SpacedContent {
  text?: { en?: unknown; vi?: unknown };
  explanation?: { en?: unknown; vi?: unknown } | null;
  answer?: { choices?: Record<string, unknown>; correct?: unknown };
}

export interface ContentSpacing {
  /** New value by field: `text.en`, `explanation.vi`, `choices.A`. Only changed fields are listed. */
  changes: Map<string, string>;
  listPairs: Set<string>;
  unclear: string[];
}

const string = (value: unknown) => typeof value === "string" ? value : "";

/**
 * Whether choices such as "15,21" are two numbers and not the Vietnamese decimal 15,21: the English explanation has to
 * use both numbers of the correct choice separately, and never the decimal 15.21.
 */
function choicePairs(content: SpacedContent): { pairs: string[]; proven: boolean } {
  const values = Object.values(content.answer?.choices ?? {}).map(string);
  const pairs = values.flatMap(value => /^\(?(\d+,\d+)\)?[;.]?$/.exec(value.trim())?.[1] ?? []);
  if (!pairs.length) return { pairs, proven: false };
  const correct = /(\d+),(\d+)/.exec(string(content.answer?.choices?.[String(content.answer.correct)]));
  const english = `${string(content.text?.en)}\n${string(content.explanation?.en)}`;
  const has = (number: string) => new RegExp(`(?<![\\d.,])${number}(?![\\d]|[.,]\\d)`).test(english);
  const proven = pairs.length === values.length && !pairs.some(pair => /^0|,0\d/.test(pair)) && !!correct
    && !pairs.some(pair => english.includes(pair.replace(",", "."))) && has(correct[1]!) && has(correct[2]!);
  return { pairs, proven };
}

/** Spacing changes for every Static field of a question. */
export function contentSpacing(content: SpacedContent): ContentSpacing {
  const changes = new Map<string, string>();
  const listPairs = new Set<string>();
  const unclear: string[] = [];
  const apply = (field: string, value: unknown, decimalComma: boolean) => {
    if (typeof value !== "string") return;
    const result = normalizeSpacing(value, { decimalComma, listPairs });
    result.listPairs.forEach(pair => listPairs.add(pair));
    unclear.push(...result.unclear.map(part => `${field}: ${part.trim()}`));
    if (result.text !== value) changes.set(field, result.text);
  };
  const english = `${string(content.text?.en)}\n${string(content.explanation?.en)}`;
  // "(2,3)" is a pair of coordinates when the question also has "(2,−3)" or "(7,9,11)".
  const everything = `${english}\n${Object.values(content.answer?.choices ?? {}).map(string).join("\n")}`;
  if (/\(\d+,\s?[-−]\d|\(\d+(?:,\s?\d+){2,}\)/.test(everything))
    for (const [, pair] of everything.matchAll(/\((\d+,\d+)\)/g)) listPairs.add(pair!);
  // Some translated questions keep the Vietnamese decimal comma in English: "0,50", "B (5,93)".
  const englishDecimalComma = /(?<![\d.,])(?:0,\d|\d+,\d{1,2}(?!\d|\s*,|,| (?:and|or|&) \d))/.test([...listPairs].reduce((text, pair) => text.replaceAll(pair, ""), english).replace(/\d+\s*,\s*(?=\d+,\d)/g, ""));
  const { pairs, proven } = choicePairs(content);
  if (proven) pairs.forEach(pair => listPairs.add(pair));
  for (const group of ["text", "explanation"] as const) {
    apply(`${group}.en`, content[group]?.en, englishDecimalComma);
    apply(`${group}.vi`, content[group]?.vi, true);
  }
  for (const [key, value] of Object.entries(content.answer?.choices ?? {})) apply(`choices.${key}`, value, true);
  return { changes, listPairs, unclear };
}
