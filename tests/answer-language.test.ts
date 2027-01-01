import assert from "node:assert/strict";
import test from "node:test";
import { checkAnswerLanguage, marksValuesRight } from "../src/features/quiz-editor/domain/answer-language.js";

const check = (correct: unknown, text = "How many?", more: Record<string, unknown> = {}) => checkAnswerLanguage({ text_en: text, answer: { type: "input", correct, ...more } });

test("valid answers are left alone", () => {
  for (const correct of ["12", "-1.5", "green", "1/2", "1,57", "1,234,567", "7:5", "2A3B", "x = 6, y = 5", "cột: 3, hàng: 1", "$\\frac{1}{2}$", "1 + 3 + 5 − 9 = 0", "(x^2 + 2)(x^2 − 2)", "Thursday, May 14", "△", { a: "40", b: "169" }])
    assert.equal(check(correct), undefined, JSON.stringify(correct));
  assert.equal(check("C", "", { type: "text_choice", choices: { C: "12, 15" } }), undefined);
  assert.equal(check("8:30", "", { inputType: "time" }), undefined);
  assert.equal(check("7", "", { accepted: ["7", "11"] }), undefined);
});

test("labelled parts in one text get one value for each label", () => {
  for (const correct of ["a) 7; b) 45", "a) 7 (a); b) 45 (b)", "a) 7\nb) 45", "a) 7 and b) 45"]) {
    const result = check(correct);
    assert.deepEqual(result?.fixed, { type: "input", correct: { a: "7", b: "45" } }, correct);
  }
  assert.deepEqual(check("A: 2, B: 3")?.fixed, { type: "input", correct: { A: "2", B: "3" } });
  const numbered = check("1) 1.69\n2) 36.6")?.fixed;
  assert.deepEqual(numbered?.correct, ["1.69", "36.6"]);
  assert.equal(marksValuesRight({ text_en: "", answer: numbered! }, numbered!, ["1.69", "36.6"]), true);
});

test("values without labels use the parts that the question asks for", () => {
  const text = "a)What color is it?\nb)How many?";
  const result = check("green, 29", text);
  assert.deepEqual(result?.fixed, { type: "input", correct: { a: "green", b: "29" } });
  assert.equal(result?.sameForStudent, true);
  assert.deepEqual(check("green and 29", text)?.fixed, result?.fixed);
  assert.equal(marksValuesRight({ text_en: text, answer: result!.fixed! }, result!.fixed!, ["green", "29"]), true);
  assert.equal(marksValuesRight({ text_en: text, answer: result!.fixed! }, result!.fixed!, ["29", "green"]), false);
});

test("an answer with more than one meaning is for a person", () => {
  for (const [correct, problem] of [["12 and 15", "list"], ["12 và 15", "list"], ["12, 15", "list"], ["(−1; 1), (0; 0)", "list"], ["1,2,3", "list"], ["x = 2 or x = 3", "alternatives"], ["a) 1, 2; b) 5", "list"],
    ["AB = AC, AM ⊥ BC", "sentence"], ["Start at the top left dot and go right", "sentence"], ["", "empty"]] as const) {
    const result = check(correct);
    assert.equal(result?.problem, problem, correct);
    assert.equal(result?.fixed, undefined, correct);
  }
});

test("parts that are only named are not taken as values", () => {
  const result = check("a), b)", "Which are true? a) 1 < 2 b) 2 < 3");
  assert.equal(result?.problem, "list");
  assert.equal(result?.fixed, undefined);
  assert.match(check("2A: 34, 2B: 30")!.reason, /"2A": 34, "2B": 30/);
});

test("a unit moves beside the box", () => assert.deepEqual(check("450 km")?.fixed, { type: "input", correct: "450", unit: "km" }));
