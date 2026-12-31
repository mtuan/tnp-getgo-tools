// Some PDF fonts (TIMO, HKIMO papers) print “ and ” but store them as ‚ (U+201A) and ‛ (U+201B) in their hidden text.
// ‛ never closes a quotation in real text, so a ‚…‛ pair is always this mistake. German „…“ and ‚…‘ are real and stay.

const pair = /‚([^‚‛]*)‛/gu;

// The same fonts store the … that ends a sequence as <: "12、21、30、<". A line with > or = or another < is about signs.
const sequenceEnd = /^([^<>=\n]*)<([ \t]*(\$*)[ \t]*\.?[ \t]*)$/gmu;
const separators = /[,、]/gu, symbols = /[\u25A0-\u25FF\u2605\u2606\uE000-\uF8FF]/gu;

const restoreSequenceEnds = (value: string) => value.replace(sequenceEnd, (match, sequence: string, end: string, dollars: string) => {
  if ((sequence.match(separators)?.length ?? 0) < 2 && (sequence.match(symbols)?.length ?? 0) < 3) return match;
  // Inside a formula the dots are a command, as in the other sequences.
  return `${sequence}${dollars ? "\\ldots" : "…"}${end}`;
});

/** ‚+‛ becomes “+”, and the < that ends a sequence becomes …. Nothing else in the text changes. */
export const restorePdfQuotes = (value: string): string => {
  const quoted = value.includes("‛") ? value.replace(pair, "“$1”") : value;
  return quoted.includes("<") ? restoreSequenceEnds(quoted) : quoted;
};

/** Every string inside a value, such as an answer with its choices. */
export function restorePdfQuotesIn<T>(value: T): T {
  if (typeof value === "string") return restorePdfQuotes(value) as T;
  if (Array.isArray(value)) return value.map(restorePdfQuotesIn) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restorePdfQuotesIn(item)])) as T;
  return value;
}
