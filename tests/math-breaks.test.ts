import assert from "node:assert/strict";
import test from "node:test";
import { narrowerLatex, splitInlineLatexAtCommas, splitStackedLatex } from "../src/shared/ui/mathBreaks";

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

test("an aligned block splits into lines that can wrap", () => {
  assert.deepEqual(
    splitStackedLatex("\\begin{aligned}&\\left(1+\\frac{1}{47}\\right)+\\cdots\\\\&\\quad+\\left(46+2\\right)\\end{aligned}"),
    ["\\left(1+\\frac{1}{47}\\right)+\\cdots", "{}+\\nobreak \\left(46+2\\right)"],
  );
  assert.deepEqual(splitStackedLatex("\\begin{aligned}x&=1+2\\\\[4pt]&=3\\end{aligned}"), ["x {}=1+2", "{}=\\nobreak 3"]);
});

test("formulas that are not one stack of lines are not split", () => {
  for (const latex of ["1+2", "S=\\begin{aligned}1\\\\2\\end{aligned}", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}",
    "\\begin{aligned}a&=1&b&=2\\end{aligned}", "\\begin{aligned}1\\end{aligned}+\\begin{aligned}2\\end{aligned}"])
    assert.equal(splitStackedLatex(latex), null, latex);
});

test("a formula too wide for its line gets ways to wrap in more places", () => {
  assert.deepEqual(narrowerLatex("2 \\times \\left[1 + 2\\right]"),
    [["2 \\times \\mathopen{\\left[\\vphantom{1 + 2}\\right.}1 + 2\\mathclose{\\left.\\vphantom{1 + 2}\\right]}"]]);
  assert.deepEqual(narrowerLatex("\\text{two words}=3"), [["\\text{two }\\allowbreak \\text{words}=3"]]);
  assert.deepEqual(narrowerLatex("\\frac{1+2}{7}"), [["\\frac{\\begin{gathered}1+{}\\\\2{}\\end{gathered}}{7}"]]);
});

test("a formula that can't wrap in more places is left alone", () => {
  for (const latex of ["1+2", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "\\left(1 \\middle| 2\\right)", "\\left(1+2"])
    assert.deepEqual(narrowerLatex(latex), [], latex);
});
