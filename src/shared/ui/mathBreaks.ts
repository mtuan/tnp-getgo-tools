/**
 * KaTeX only lets an inline formula wrap after a relation (=, <) or a binary
 * operator (+, −). A long list such as `\frac11, \frac12, …, \frac{k}{1}`
 * therefore renders as one unbreakable box that runs past the line.
 *
 * splitInlineLatexAtCommas cuts such a formula at its top-level commas so each
 * piece can be rendered on its own and the line can wrap between them, like
 * ordinary text. The comma stays at the end of its piece. Commas are left alone
 * when they are inside braces, ( ), [ ], \{ \}, \left…\right or an environment,
 * when they are an escape such as `\,`, or when they sit between two digits
 * (a decimal comma such as 3,5). Only the rendering is split: stored LaTeX is
 * never changed.
 */
export function splitInlineLatexAtCommas(latex: string): string[] {
  const pieces: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < latex.length; index += 1) {
    const char = latex[index];
    if (char === "\\") {
      const name = /^\\([a-zA-Z]+)/.exec(latex.slice(index))?.[1];
      if (name === "left" || name === "begin") depth += 1;
      else if (name === "right" || name === "end") depth = Math.max(0, depth - 1);
      else if (!name && (latex[index + 1] === "{")) depth += 1;
      else if (!name && (latex[index + 1] === "}")) depth = Math.max(0, depth - 1);
      // Skip the whole command name, or the single escaped character.
      index += name ? name.length : 1;
      // \left( and \right) carry their own delimiter; don't count it twice.
      if ((name === "left" || name === "right") && /[([\])]/.test(latex[index + 1] ?? "")) index += 1;
      continue;
    }
    if (char === "{" || char === "(" || char === "[") depth += 1;
    else if (char === "}" || char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) {
      const between = /\d/.test(latex[index - 1] ?? "") && /\d/.test(latex[index + 1] ?? "");
      if (between) continue;
      const piece = latex.slice(start, index + 1).trim();
      if (piece !== ",") pieces.push(piece);
      else if (pieces.length) pieces[pieces.length - 1] += ",";
      else pieces.push(piece);
      start = index + 1;
    }
  }
  const rest = latex.slice(start).trim();
  if (rest) pieces.push(rest);
  return pieces.length ? pieces : [latex];
}
