import { parseMathText } from "@tnp/getgo-logics/quiz-builder";

export type ProtectedMarkdownMath = {
  markdown: string;
  formulas: ReadonlyMap<string, { latex: string; inline: boolean }>;
};

/** A line that is only > or >=, which Markdown reads as an empty quote. */
const comparisonLinePattern = /^(\s*)>(=?)(\s*)$/gm;

/** What follows a sign in an expression: nothing, a number, a formula, a bracket, a blank, an image or a one-letter variable. */
const operandPattern = /^(?:$|[\d$(\\_?□☐]|!\[|GETGOMATHPLACEHOLDER|\p{L}(?=\s*(?:$|[-+−×÷*/=<>^,.)\d])))/u;

/**
 * Shows a sign that starts a line of the question's own content, such as the item "+", "- 5" or the "+ 45" of a written
 * sum, instead of reading it as a bullet, heading or quote. Real lists stay lists: items that start with words, two or
 * more lines with the same "-", "*" or ">", and lines nested under an item. Only the display changes, never the value.
 */
export function escapeContentSigns(markdown: string): string {
  if (markdown.includes("```")) return markdown;
  const lines = markdown.split("\n");
  const signs = lines.map(line => /^( {0,3})([-+*>#])(?:[ \t]+(.*?))?\s*$/.exec(line));
  const count = (sign: string) => signs.filter(match => match?.[2] === sign && match[3]).length;
  return lines.map((line, index) => {
    const match = signs[index];
    if (!match) return line;
    const [, indent, sign, rest = ""] = match;
    const nested = indent.length > 1 && signs.slice(0, index).some(previous => previous?.[3]);
    const opensBlock = !rest && /^\s+\S/.test(lines[index + 1] ?? "");
    const listed = Boolean(rest) && (sign === "#" || (sign !== "+" && count(sign) > 1));
    return nested || opensBlock || listed || !operandPattern.test(rest) ? line : line.replace(sign, `\\${sign}`);
  }).join("\n");
}

/** Hide LaTeX and content signs from Markdown, which otherwise consumes delimiters and row separators. GetGo Web has the same rules. */
export function protectMarkdownMath(value: string): ProtectedMarkdownMath {
  const formulas = new Map<string, { latex: string; inline: boolean }>();
  let index = 0;
  const markdown = parseMathText(value).map((segment) => {
    if (segment.type === "text") return segment.value;
    if (segment.type === "markdown") return segment.value.markdown;
    const marker = `GETGOMATHPLACEHOLDER${index}TOKEN`;
    index += 1;
    formulas.set(marker, segment.value);
    return marker;
  }).join("").replace(comparisonLinePattern, "$1\\>$2$3");
  return {
    markdown: escapeContentSigns(markdown),
    formulas,
  };
}

/**
 * A formula on its own line already starts and ends its line. The line break written next to it would add an empty
 * line, so it is left out of the text before (`beforeBlock`) or after (`afterBlock`) such a formula.
 */
export function trimBesideMathBlock(text: string, afterBlock: boolean, beforeBlock: boolean): string {
  const start = afterBlock ? text.replace(/^[ \t]*\r?\n/, "") : text;
  return beforeBlock ? start.replace(/\r?\n[ \t]*$/, "") : start;
}
