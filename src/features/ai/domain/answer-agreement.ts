import { isTimeAnswer, normalizedTimeAnswer } from "@tnp/getgo-logics/domain";
import { conclusionParts } from "./answer-conclusion.js";

const comparable = (answer: string) => answer.normalize("NFKC").toLowerCase()
  .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
  // Thousands separators, but not the comma and space of a two-part answer such as "15, 113".
  .replace(/(\d)[,.](?=\d{3}(?!\d))/g, "$1").replace(/[$\s]/g, "").replace(/−/g, "-").replace(/[.;,]+$/, "");

/** Whether two answers are the same value; a unit on only one of them ("21 minutes" and "21") does not matter. */
export function sameAnswer(left: string, right: string) {
  const [a, b] = [comparable(left), comparable(right)];
  if (a === b) return true;
  // A picked time is stored as "20:05", while an explanation may write "8:05 p.m.".
  if (isTimeAnswer(left) && isTimeAnswer(right)) return normalizedTimeAnswer(left) === normalizedTimeAnswer(right);
  const value = (text: string) => /^(-?\d+(?:[./]\d+)?)([^\d./:,;=+*×÷-]*)$/u.exec(text);
  const [first, second] = [value(a), value(b)];
  return Boolean(first && second && first[1] === second[1] && (!first[2] || !second[2]));
}

const finalAnswer = /^\s*(?:\*\*)?(?:the (?:correct )?answer is|(?:vậy )?đáp án(?: đúng)? là)\s*:?\s*(.+?)\s*$/iu;

const listItem = /^\s*(?:[-*•]|\d+[.)])\s+/u;
const checkItem = /^\s*(?:[-*•]|\d+[.)])\s+(?:\*\*)?(?:check|verify|kiểm tra|thử lại)(?!\p{L})/iu;

/** The steps without the closing check, whose numbers do not show that the steps reached the answer. */
function withoutFinalCheck(lines: string[]) {
  const items = lines.flatMap((line, index) => listItem.test(line) ? [index] : []);
  const last = items.at(-1);
  // Trying one value after another is the solution itself, not a closing check.
  if (items.length < 2 || !checkItem.test(lines[last!]) || checkItem.test(lines[items.at(-2)!])) return lines;
  return lines.slice(0, last);
}

/**
 * Whether an explanation visibly fails to reach the answer: it ends on another option letter or whole number, or its
 * working never mentions a whole-number answer ("9 + 30 = 39 … The answer is 27"). Other answers are not judged.
 */
export function explanationMissesAnswer(explanation: string, answer: string) {
  const expected = comparable(answer);
  const simple = /^(?:[a-z]|\d+)$/;
  if (!simple.test(expected)) return false;
  const lines = explanation.split(/\r?\n/);
  const stated = lines.map(line => finalAnswer.exec(line)?.[1]).filter(value => value !== undefined).at(-1);
  if (stated !== undefined) {
    const { value: named, letter } = conclusionParts(stated.replace(/\*/g, ""));
    // "30 (D)" states the choice D and the value 30.
    const value = comparable(letter && /[a-z]/.test(expected) ? letter : named);
    if (simple.test(value) && /\d/.test(value) === /\d/.test(expected) && value !== expected) return true;
  }
  // Small numbers are often written as words ("count six zeros").
  if (!/^\d+$/.test(expected) || Number(expected) <= 12) return false;
  const working = withoutFinalCheck(lines.filter(line => !finalAnswer.test(line))).join("\n").normalize("NFKC").replace(/\{,\}/g, ",");
  if (!/\d/.test(working)) return false;
  const numbers = (text: string): string[] => text.match(/\d+/g) ?? [];
  return !numbers(working).includes(expected) && !numbers(working.replace(/(\d)[,.\s](?=\d{3}(?!\d))/g, "$1")).includes(expected);
}
