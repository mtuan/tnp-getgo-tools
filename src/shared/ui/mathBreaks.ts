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

/** Environments that only stack lines; their lines can be shown one below the other without losing meaning. */
const stackedEnvironment = /^\\begin\{(aligned|align\*?|gathered|gather\*?|split)\}(?:\[[a-z]\])?([\s\S]*)\\end\{\1\}$/;
const leadingSpace = /^(?:\\(?:qquad|quad|enspace|[,;:! ])|~|\s)+/;
const leadingOperator = /^(?:[+\-=<>]|\\(?:times|div|cdot|pm|mp|approx|equiv|neq?|leq?|geq?|Rightarrow|Leftrightarrow|implies|iff)(?![a-zA-Z]))/;

/**
 * KaTeX draws an `aligned` (or `gathered`, `split`, …) block as one table that can never wrap. This returns its lines
 * as separate formulas, which do wrap after + and =, for when the block is too wide for the page. Returns null when
 * the formula is not such a block, or when its lines have several columns that belong together.
 */
export function splitStackedLatex(latex: string): string[] | null {
  const body = stackedEnvironment.exec(latex.trim())?.[2];
  if (body === undefined) return null;
  const lines: string[][] = [[""]];
  const add = (text: string) => { const line = lines[lines.length - 1]; line[line.length - 1] += text; };
  let depth = 0;
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === "\\") {
      const name = /^\\([a-zA-Z]+)/.exec(body.slice(index))?.[1];
      if (name === "begin") depth += 1;
      else if (name === "end") depth -= 1;
      // The block closed and another one opened: not a single stack of lines.
      if (depth < 0) return null;
      if (!name && body[index + 1] === "\\" && depth === 0) {
        lines.push([""]);
        index += 1;
        // The optional extra line spacing of `\\[4pt]`.
        const spacing = /^\s*\[-?[\d.]+\s*[a-z]+\]/.exec(body.slice(index + 1));
        if (spacing) index += spacing[0].length;
        continue;
      }
      const command = name ? `\\${name}` : body.slice(index, index + 2);
      add(command);
      index += command.length - 1;
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    if (char === "&" && depth === 0) lines[lines.length - 1].push("");
    else add(char);
  }
  if (depth !== 0 || lines.some(cells => cells.length > 2)) return null;
  return lines.filter(cells => cells.some(cell => cell.trim())).map(cells => {
    const [before, after] = cells.length === 2 ? cells : ["", cells[0]];
    if (before.trim()) return `${before.trim()} {}${after.trim()}`;
    const line = after.replace(leadingSpace, "").trim();
    const operator = leadingOperator.exec(line)?.[0];
    // A line that starts with an operator keeps it next to what follows.
    return operator ? `{}${operator}\\nobreak ${line.slice(operator.length).trim()}` : line;
  });
}
