/**
 * AI-written generator code often puts LaTeX into an ordinary string with one backslash: '$\frac{x}{a}$'. JavaScript
 * reads `\f` as a form feed and drops the backslash of `\p` or `\s`, so the question renders `$<FF>rac{x}{a}$` and
 * `pm sqrt`. This doubles the backslash of every known LaTeX command in a cooked string or template (not String.raw),
 * so the code means what its author meant. `\n` stays a newline: only `\neq`, `\not`, `\notin` and `\nabla` count
 * as commands among words that start with n.
 */
const latexCommands = new Set([
  "frac", "dfrac", "tfrac", "sqrt", "pm", "mp", "times", "cdot", "cdots", "div", "left", "right", "big", "Big",
  "le", "leq", "ge", "geq", "neq", "not", "notin", "nabla", "approx", "equiv", "sim", "simeq", "cong", "propto",
  "infty", "pi", "alpha", "beta", "gamma", "delta", "Delta", "epsilon", "varepsilon", "theta", "lambda", "mu",
  "rho", "sigma", "Sigma", "tau", "phi", "varphi", "omega", "Omega", "angle", "measuredangle", "triangle",
  "circ", "degree", "text", "textbf", "mathrm", "mathbf", "mathbb", "operatorname", "overline", "underline",
  "overrightarrow", "vec", "hat", "bar", "widehat", "sum", "prod", "int", "log", "ln", "lg", "sin", "cos", "tan",
  "cot", "lim", "max", "min", "gcd", "in", "subset", "subseteq", "supset", "cup", "cap", "emptyset", "varnothing",
  "ldots", "dots", "vdots", "quad", "qquad", "begin", "end", "binom", "Rightarrow", "Leftarrow",
  "Leftrightarrow", "rightarrow", "leftarrow", "to", "perp", "parallel", "forall", "exists", "mid", "lfloor",
  "rfloor", "lceil", "rceil", "langle", "rangle", "displaystyle", "boxed", "square", "blacksquare", "star",
  "dfrac", "overset", "underset", "stackrel", "mathit", "boldsymbol", "lvert", "rvert", "vert", "Vert", "hline",
]);

function repairEscapes(body: string): string {
  let out = "";
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]!;
    if (char !== "\\") { out += char; continue; }
    const next = body[index + 1] ?? "";
    if (!/[A-Za-z]/.test(next)) { out += char + next; index += 1; continue; }
    const word = /^[A-Za-z]+/.exec(body.slice(index + 1))![0];
    out += latexCommands.has(word) ? "\\\\" : "\\";
  }
  return out;
}

/** True when the backtick at `position` closes a `String.raw` tag. */
function isRawTag(source: string, position: number): boolean {
  return /String\s*\.\s*raw\s*$/.test(source.slice(Math.max(0, position - 40), position));
}

export function repairLatexEscapes(source: string): string {
  let out = "";
  let index = 0;
  // Each entry is an open template; `depth` counts braces inside its current `${...}`.
  const templates: { raw: boolean; depth: number }[] = [];
  let inExpression = false;
  const readTemplateChunk = (raw: boolean) => {
    let chunk = "";
    while (index < source.length) {
      const char = source[index]!;
      if (char === "\\") { chunk += char + (source[index + 1] ?? ""); index += 2; continue; }
      if (char === "`") { out += (raw ? chunk : repairEscapes(chunk)) + "`"; index += 1; templates.pop(); inExpression = templates.length > 0; return; }
      if (char === "$" && source[index + 1] === "{") { out += (raw ? chunk : repairEscapes(chunk)) + "${"; index += 2; templates.at(-1)!.depth = 0; inExpression = true; return; }
      chunk += char; index += 1;
    }
    out += raw ? chunk : repairEscapes(chunk);
  };
  while (index < source.length) {
    const char = source[index]!;
    const nextChar = source[index + 1];
    if (char === "/" && nextChar === "/") {
      const end = source.indexOf("\n", index);
      const stop = end < 0 ? source.length : end;
      out += source.slice(index, stop); index = stop; continue;
    }
    if (char === "/" && nextChar === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(index, stop); index = stop; continue;
    }
    if (char === "'" || char === "\"") {
      let body = "";
      index += 1;
      while (index < source.length && source[index] !== char && source[index] !== "\n") {
        if (source[index] === "\\") { body += source[index]! + (source[index + 1] ?? ""); index += 2; continue; }
        body += source[index]; index += 1;
      }
      out += char + repairEscapes(body) + (source[index] === char ? char : "");
      if (source[index] === char) index += 1;
      continue;
    }
    if (char === "`") {
      const raw = isRawTag(source, index);
      out += "`"; index += 1;
      templates.push({ raw, depth: 0 });
      readTemplateChunk(raw);
      continue;
    }
    if (inExpression && templates.length) {
      const template = templates.at(-1)!;
      if (char === "{") template.depth += 1;
      if (char === "}") {
        if (template.depth === 0) { out += "}"; index += 1; readTemplateChunk(template.raw); continue; }
        template.depth -= 1;
      }
    }
    out += char; index += 1;
  }
  return out;
}

/** The generator fields of a proposal or a list of changes, with LaTeX escapes repaired. */
export function repairProposalLatexEscapes<T extends object>(proposal: T): T {
  const fields = ["paramsGeneratorTs", "questionGeneratorTs", "originParamsTs", "explanationGeneratorTs"] as const;
  const result = { ...proposal } as Record<string, unknown>;
  for (const field of fields)
    if (typeof result[field] === "string") result[field] = repairLatexEscapes(result[field] as string);
  return result as T;
}
