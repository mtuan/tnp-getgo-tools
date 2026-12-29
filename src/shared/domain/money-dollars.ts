import { mathTextSourceRanges } from "@tnp/getgo-logics/quiz-builder";

/** Stands for a `$` that is not part of a formula, such as the one in "$5.35". Private use, never in a question. */
export const moneyDollar = "\uE010";

/**
 * Hides every `$` outside a formula, so that a `$...$` pattern cannot pair the prices of a sentence. What is a formula
 * is decided by the parser that also renders the text. Undo with `showMoneyDollars`.
 */
export function hideMoneyDollars(text: string): string {
  if (!text.includes("$")) return text;
  let hidden = "";
  let position = 0;
  for (const { start, end } of mathTextSourceRanges(text)) {
    hidden += text.slice(position, start).replaceAll("$", moneyDollar) + text.slice(start, end);
    position = end;
  }
  return hidden + text.slice(position).replaceAll("$", moneyDollar);
}

export const showMoneyDollars = (text: string): string => text.replaceAll(moneyDollar, "$");
