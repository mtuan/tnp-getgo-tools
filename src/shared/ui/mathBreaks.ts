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

const command = /^\\(?:[a-zA-Z]+|[\s\S])/;

/** The end of the `{…}` group that starts at `start`, just past its closing brace; -1 when there is none. */
function groupEnd(latex: string, start: number): number {
  if (latex[start] !== "{") return -1;
  let depth = 0;
  for (let index = start; index < latex.length; index += 1) {
    if (latex[index] === "\\") index += 1;
    else if (latex[index] === "{") depth += 1;
    else if (latex[index] === "}" && (depth -= 1) === 0) return index + 1;
  }
  return -1;
}

/**
 * Walks the outer level of a formula: `visit` gets each command or character that is outside every `{…}` group and
 * every environment, and may return the index to go on from.
 */
function walkOuterLevel(latex: string, visit: (token: string, index: number) => number | void) {
  let environments = 0;
  for (let index = 0; index < latex.length;) {
    if (latex[index] === "{") {
      const end = groupEnd(latex, index);
      if (end < 0) return;
      index = end;
      continue;
    }
    const token = command.exec(latex.slice(index))?.[0] ?? latex[index];
    if (token === "\\begin") environments += 1;
    const next = environments === 0 ? visit(token, index) : undefined;
    if (token === "\\end") environments -= 1;
    index = typeof next === "number" ? next : index + token.length;
  }
}

const delimiter = /^\s*(?:\\[a-zA-Z]+|\\[\s\S]|[^\\\s])/;

/**
 * KaTeX never wraps inside \left…\right. This draws the two brackets on their own, still as tall as their content, so
 * the content can wrap after + and =. `depth` is how many levels of nested brackets are opened this way.
 */
function openBrackets(latex: string, depth: number): string {
  if (depth === 0) return latex;
  let result = "";
  let copied = 0;
  walkOuterLevel(latex, (token, index) => {
    if (token !== "\\left") return;
    const left = delimiter.exec(latex.slice(index + token.length))?.[0];
    if (!left) return;
    const start = index + token.length + left.length;
    let level = 1;
    for (let end = start; end < latex.length; end += 1) {
      if (latex[end] !== "\\") continue;
      const name = command.exec(latex.slice(end))?.[0] ?? "\\";
      if (name === "\\middle" && level === 1) return;
      if (name === "\\left") level += 1;
      if (name === "\\right" && (level -= 1) === 0) {
        const right = delimiter.exec(latex.slice(end + name.length))?.[0];
        if (!right) return;
        const content = latex.slice(start, end);
        result += `${latex.slice(copied, index)}\\mathopen{\\left${left}\\vphantom{${content}}\\right.}`
          + `${openBrackets(content, depth - 1)}\\mathclose{\\left.\\vphantom{${content}}\\right${right}}`;
        copied = end + name.length + right.length;
        return copied;
      }
      end += name.length - 1;
    }
  });
  return result + latex.slice(copied);
}

/** Lets the words of a \text{…} wrap like ordinary words. */
const wrapWords = (latex: string) => latex.replace(/\\text\{([^{}$\\]*)\}/g, (whole, words: string) => {
  const parts = words.match(/\s*\S+\s*/g);
  return parts && parts.length > 1 ? parts.map(part => `\\text{${part}}`).join("\\allowbreak ") : whole;
});

const operator = /^(?:[+\-=<>]|\\(?:times|div|cdot|pm|mp|approx|neq?|leq?|geq?))$/;

/** Cuts a formula after its outer operators into `count` lines of about the same length; null when it can't. */
function balancedLines(latex: string, count: number): string[] | null {
  const terms: string[] = [];
  let start = 0;
  let brackets = 0;
  walkOuterLevel(latex, (token, index) => {
    if (token === "\\left") brackets += 1;
    else if (token === "\\right") brackets -= 1;
    else if (brackets === 0 && operator.test(token) && latex.slice(start, index).trim()) {
      terms.push(latex.slice(start, index + token.length));
      start = index + token.length;
    }
  });
  if (latex.slice(start).trim()) terms.push(latex.slice(start));
  if (terms.length < count) return null;
  const size = (text: string) => text.replace(/\\[a-zA-Z]+/g, "x").replace(/[\s{}]/g, "").length;
  const target = size(latex) / count;
  const lines = [""];
  let used = 0;
  for (const term of terms) {
    if (lines.length < count && lines[lines.length - 1] && used + size(term) / 2 > target * lines.length) lines.push("");
    lines[lines.length - 1] += term;
    used += size(term);
  }
  return lines;
}

/** Writes the long top or bottom of a fraction on several lines. */
function stackFractions(latex: string, count: number): string {
  let result = "";
  let copied = 0;
  const stack = (part: string) => {
    const lines = balancedLines(part, count);
    return lines && lines.length > 1
      ? `\\begin{gathered}${lines.map(line => `${line.trim()}{}`).join("\\\\")}\\end{gathered}` : part;
  };
  const skipSpace = (index: number) => index + latex.slice(index).search(/\S|$/);
  walkOuterLevel(latex, (token, index) => {
    if (!/^\\[dtc]?frac$/.test(token)) return;
    const top = skipSpace(index + token.length);
    const topEnd = groupEnd(latex, top);
    if (topEnd < 0) return;
    const bottom = skipSpace(topEnd);
    const bottomEnd = groupEnd(latex, bottom);
    if (bottomEnd < 0) return;
    result += `${latex.slice(copied, index)}${token}{${stack(latex.slice(top + 1, topEnd - 1))}}`
      + `{${stack(latex.slice(bottom + 1, bottomEnd - 1))}}`;
    copied = bottomEnd;
    return copied;
  });
  return result + latex.slice(copied);
}

/**
 * Other ways to draw a formula that is too wide even when it wraps after its outer + and =, each one easier to fit
 * than the one before. Each is a list of lines. Only the drawing changes: stored LaTeX is never changed.
 */
export function narrowerLatex(latex: string): string[][] {
  const lines = splitStackedLatex(latex) ?? [latex];
  const words = lines.map(wrapWords);
  const opened = [1, 2, 3].map(depth => words.map(line => openBrackets(line, depth)));
  const stacked = [2, 3, 4, 5, 6].map(count => opened[2].map(line => stackFractions(line, count)));
  const seen = new Set([latex]);
  return [lines, words, ...opened, ...stacked].filter(option => {
    const key = option.join("\n");
    return !seen.has(key) && seen.add(key);
  });
}
