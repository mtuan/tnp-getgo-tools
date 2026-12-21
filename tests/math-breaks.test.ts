import assert from "node:assert/strict";
import test from "node:test";
import { splitInlineLatexAtCommas } from "../src/shared/ui/mathBreaks";

test("long inline lists are split at their top-level commas", () => {
  assert.deepEqual(
    splitInlineLatexAtCommas("\\frac{1}{1}, \\frac{1}{2}, ..., \\frac{k-1}{2}, \\frac{k}{1}, ..."),
    ["\\frac{1}{1},", "\\frac{1}{2},", "...,", "\\frac{k-1}{2},", "\\frac{k}{1},", "..."],
  );
});

test("commas inside groups, brackets, escapes and decimals stay put", () => {
  for (const latex of ["f(x, y)", "[a, b]", "\\left( a, b \\right)", "\\{1, 2\\}", "\\left\\{ 1, 2 \\right\\}",
    "x\\,y", "3,5", "3{,}5", "\\text{a, b}", "\\begin{pmatrix} 1, 2 \\end{pmatrix}", "\\bigl( a, b \\bigr)"])
    assert.deepEqual(splitInlineLatexAtCommas(latex), [latex], latex);
});

test("a list of points splits between the points only", () => {
  assert.deepEqual(splitInlineLatexAtCommas("(1, 2), (3, 4)"), ["(1, 2),", "(3, 4)"]);
});
