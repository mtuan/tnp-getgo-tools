import assert from "node:assert/strict";
import test from "node:test";
import { contentSpacing, normalizeSpacing, respaceGenerator } from "../src/features/quiz-editor/domain/content-spacing.js";

const spaced = (text: string, decimalComma = false) => normalizeSpacing(text, { decimalComma }).text;

test("uneven lists get one space after each comma and none before it", () => {
  assert.equal(spaced("1, 2,4, 7,11,(     ) ,(     ),29,37,…"), "1, 2, 4, 7, 11, (     ), (     ), 29, 37, …");
  assert.equal(spaced("3 , 4 , 7 , … , 9"), "3, 4, 7, …, 9");
  assert.equal(spaced("21,35,63,45,70,17", true), "21, 35, 63, 45, 70, 17");
});

test("operators get even spaces inside a calculation", () => {
  assert.equal(spaced("7 +17 + 27 = 3× 17"), "7 + 17 + 27 = 3 × 17");
  assert.equal(spaced("120 ÷2 + 120 ÷5 -120÷10"), "120 ÷ 2 + 120 ÷ 5 - 120 ÷ 10");
});

test("numbers, ratios, formulas, dates and lost formulas stay as they are", () => {
  for (const text of ["1,000 and 2,481,480", "AB : BC = 2 : 1", "Point A(1, -10)", "$1,2, 3$ and $x+ 1$", "on 21-03-2003", "Find . Take .", "a) 1 + 2 = 3; b) −1/9", "$1, 3, 5,$ or $9$", "2, . . . , 6"])
    assert.equal(spaced(text), text);
  for (const text of ["Giá 22,50 đô la, còn 1,00", "180 : 2 = 90", "0,(3)", "điền vào dấu ?"]) assert.equal(spaced(text, true), text);
  assert.deepEqual(normalizeSpacing("892, 485, 364,624.").unclear, ["364,624."]);
});

test("a tight pair in the choices is a list only when the English explanation uses both numbers", () => {
  const question = (en: string) => ({ text: { en: "Find them." }, explanation: { en }, answer: { correct: "B", choices: { A: "15,21", B: "16,22" } } });
  assert.deepEqual([...contentSpacing(question("11 + 5 = 16. 16 + 6 = 22.")).changes], [["choices.A", "15, 21"], ["choices.B", "16, 22"]]);
  assert.equal(contentSpacing(question("The answer is 16.22.")).changes.size, 0);
});

test("generator text is respaced around its values, not inside the code", () => {
  const source = "({ a, b }) => ({ text: QB.fmt`1, ${[a,b].join(',')},${b} ,…`, pair: f(a,b) })";
  assert.equal(respaceGenerator(source, new Set(), false), "({ a, b }) => ({ text: QB.fmt`1, ${[a,b].join(',')}, ${b}, …`, pair: f(a,b) })");
  assert.equal(respaceGenerator(source, new Set(), true), "({ a, b }) => ({ text: QB.fmt`1, ${[a,b].join(', ')}, ${b}, …`, pair: f(a,b) })");
});
