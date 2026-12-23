import assert from "node:assert/strict";
import test from "node:test";
import { latexRenderErrors } from "../src/features/ai/domain/latex-render-check.js";

test("accepts formulas KaTeX renders", () => {
  assert.deepEqual(latexRenderErrors("Find $\\frac{1}{2}$ and $$\\begin{array}{rl} & \\star + \\star = (\\phantom{000}) \\\\ \\hline & 100 \\end{array}$$"), []);
  assert.deepEqual(latexRenderErrors("No math here."), []);
});

test("reports unsupported commands and column specs", () => {
  const errors = latexRenderErrors("$$\\begin{array}{r@{\\;}l} & \\hfill 100 \\end{array}$$ and $\\hfill x$");
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /Unknown column alignment: @/);
  assert.match(errors[1]!, /hfill/);
});
