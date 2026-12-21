import assert from "node:assert/strict";
import test from "node:test";
import { repairLatexEscapes } from "../src/features/ai/domain/latex-escape-repair.js";

test("doubles single LaTeX backslashes in cooked strings and templates", () => {
  const source = String.raw`const a = '$\frac{x}{a} \pm \sqrt{b}$'; const b = QB.fmt` + "`Given $\\log_{${base}} 2$ and $\\left(x\\right)$`";
  const repaired = repairLatexEscapes(source);
  assert.equal(repaired, String.raw`const a = '$\\frac{x}{a} \\pm \\sqrt{b}$'; const b = QB.fmt` + "`Given $\\\\log_{${base}} 2$ and $\\\\left(x\\\\right)$`");
  const run = new Function(`const QB = { fmt: (s, ...v) => s.reduce((r, p, i) => r + p + (i < v.length ? v[i] : ''), '') }; const base = 72; ${repaired}; return [a, b]`);
  assert.deepEqual(run(), ["$\\frac{x}{a} \\pm \\sqrt{b}$", "Given $\\log_{72} 2$ and $\\left(x\\right)$"]);
});

test("leaves escaped backslashes, newlines, String.raw and comments alone", () => {
  const source = [
    String.raw`const a = '\\frac{1}{2}\nThe answer\n\nNext'`,
    "const b = String.raw`\\frac{1}{2}`",
    String.raw`// '\frac' in a comment`,
    String.raw`const c = "x \neq y and \u00b0"`,
  ].join("\n");
  const repaired = repairLatexEscapes(source);
  assert.equal(repaired, source.replace(String.raw`x \neq`, String.raw`x \\neq`));
});

test("handles nested templates inside expressions", () => {
  const source = "const s = `$\\frac{${cond ? `\\sqrt{${n}}` : '\\pi'}}{2}$`";
  assert.equal(repairLatexEscapes(source), "const s = `$\\\\frac{${cond ? `\\\\sqrt{${n}}` : '\\\\pi'}}{2}$`");
});
