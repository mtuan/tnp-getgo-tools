const comparable = (answer: string) => answer.normalize("NFKC").toLowerCase()
  .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
  // Thousands separators, but not the comma and space of a two-part answer such as "15, 113".
  .replace(/(\d)[,.](?=\d{3}(?!\d))/g, "$1").replace(/[$\s]/g, "").replace(/−/g, "-").replace(/[.;,]+$/, "");

/** Whether two answers are the same value; a unit on only one of them ("21 minutes" and "21") does not matter. */
export function sameAnswer(left: string, right: string) {
  const [a, b] = [comparable(left), comparable(right)];
  if (a === b) return true;
  const value = (text: string) => /^(-?\d+(?:[./]\d+)?)([^\d./:,;=+*×÷-]*)$/u.exec(text);
  const [first, second] = [value(a), value(b)];
  return Boolean(first && second && first[1] === second[1] && (!first[2] || !second[2]));
}

const finalAnswer = /^\s*(?:\*\*)?(?:the (?:correct )?answer is|(?:vậy )?đáp án(?: đúng)? là)\s*:?\s*(.+?)\s*$/iu;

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
    const value = comparable(stated.replace(/\*/g, ""));
    if (simple.test(value) && /\d/.test(value) === /\d/.test(expected) && value !== expected) return true;
  }
  // Small numbers are often written as words ("count six zeros").
  if (!/^\d+$/.test(expected) || Number(expected) <= 12) return false;
  const working = lines.filter(line => !finalAnswer.test(line)).join("\n").normalize("NFKC").replace(/\{,\}/g, ",");
  if (!/\d/.test(working)) return false;
  const numbers = (text: string): string[] => text.match(/\d+/g) ?? [];
  return !numbers(working).includes(expected) && !numbers(working.replace(/(\d)[,.\s](?=\d{3}(?!\d))/g, "$1")).includes(expected);
}
