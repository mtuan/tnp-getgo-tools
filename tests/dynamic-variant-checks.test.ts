import assert from "node:assert/strict";
import test from "node:test";
import { canShuffleChoices, dynamicVariantDefects, stuckAnswerDefect } from "../src/features/quiz-editor/domain/dynamic-variant-checks.js";

const origin = {
  text_en: "A safe holds 2520 coins and 252 are left.",
  explanation: { en: "Since 252/2520 = 1/10, there were 9 pirates.", vi: "Có 9 tên." },
  answer: { type: "text_choice", correct: "B", choices: { A: 8, B: 9, C: 10, D: 11, E: 12 } },
};

test("a whole-number variant with one valid correct choice passes", () => {
  assert.deepEqual(dynamicVariantDefects({ ...origin, text_en: "A safe holds 840 coins and 105 are left." }, origin), []);
});

test("fractions, broken values and broken choice sets are reported", () => {
  const defects = dynamicVariantDefects({
    text_en: "A safe holds 847 coins; the first pirate takes 423.5 coins and NaN remain.",
    explanation: origin.explanation,
    answer: { type: "text_choice", correct: "F", choices: { A: 8, B: 8, C: 10, D: 11 } },
  }, origin);
  assert.ok(defects.some(defect => defect.includes('"423.5"')));
  assert.ok(defects.some(defect => defect.includes('"NaN"')));
  assert.ok(defects.some(defect => defect.includes("4 choices instead of 5")));
  assert.ok(defects.some(defect => defect.includes('"F" correct')));
  assert.ok(defects.some(defect => defect.includes("repeats the choice 8")));
});

test("values the original already shows are not reported", () => {
  const withHalf = { ...origin, explanation: { en: "It has 4.5 units." } };
  assert.deepEqual(dynamicVariantDefects({ ...withHalf, explanation: { en: "It has 6.5 units." } }, withHalf), []);
});

test("a varied choice question whose correct letter never moves is reported", () => {
  const draws = (correct: (index: number) => string, choices = (index: number): Record<string, unknown> => ({ A: index, B: index + 1 })) =>
    Array.from({ length: 40 }, (_, index) => ({ text_en: `Question ${index}`, answer: { type: "text_choice", correct: correct(index), choices: choices(index) } }));
  assert.match(stuckAnswerDefect(draws(() => "B")) ?? "", /correct answer is B in all 40/);
  assert.equal(stuckAnswerDefect(draws(index => "AB"[index % 2])), undefined);
  // Letters that belong to the picture stay in place, and a fixed template has nothing to vary.
  assert.equal(stuckAnswerDefect(draws(() => "B", () => ({ A: "in A", B: "in B" }))), undefined);
  assert.equal(stuckAnswerDefect(draws(() => "B").map(() => draws(() => "B")[0])), undefined);
});

test("a correct catch-all option may keep its last letter while the wrong choices move", () => {
  const draws = (otherChoiceKey?: string) => Array.from({ length: 40 }, (_, index) => ({ text_en: "Find y.", answer: {
    type: "text_choice", correct: "C", ...(otherChoiceKey ? { otherChoiceKey } : {}),
    choices: index % 2 ? { A: 1, B: 2, C: "None of the above" } : { A: 2, B: 1, C: "None of the above" } } }));
  assert.equal(stuckAnswerDefect(draws("C")), undefined);
  assert.match(stuckAnswerDefect(draws()) ?? "", /correct answer is C/);
});

test("choices can change places unless they name letters or are signs or pictures", () => {
  const answer = (...choices: unknown[]) => ({ type: "text_choice", correct: "A", choices: Object.fromEntries(choices.map((choice, index) => ["ABCDE"[index], choice])) });
  assert.equal(canShuffleChoices({ ...answer("106°", "108°", "None of the above"), otherChoiceKey: "C" }), true);
  assert.equal(canShuffleChoices(answer("in A", "in B")), false);
  assert.equal(canShuffleChoices(answer("<", ">", "=")), false);
  assert.equal(canShuffleChoices(answer("![](asset:a.png)", "![](asset:b.png)")), false);
  assert.equal(canShuffleChoices({ type: "text_input", value: "8" }), false);
});

test("a new version whose options lost their Vietnamese text is reported", () => {
  const day = (choices: Record<string, unknown>, choices_vn?: Record<string, string>, extra = {}) =>
    ({ text_en: "Which day?", text_vn: "Thứ mấy?", answer: { type: "text_choice", correct: "A", choices, ...(choices_vn ? { choices_vn } : {}), ...extra } });
  const original = day({ A: "Monday", B: "None of the above" }, { A: "Thứ Hai", B: "Không có đáp án nào đúng" });
  assert.deepEqual(dynamicVariantDefects(day({ A: "Friday", B: "None of the above" }, { A: "Thứ Sáu", B: "Không có đáp án nào đúng" }), original), []);
  assert.ok(dynamicVariantDefects(day({ A: "Friday", B: "None of the above" }, { A: "Thứ Sáu" }), original).some(defect => defect.includes("None of the above")));
  const minutes = day({ A: "5 minutes", B: "8 minutes" }, { A: "5 phút", B: "8 phút" });
  assert.ok(dynamicVariantDefects(day({ A: 6, B: 9 }, undefined, { unit: "minutes" }), minutes).some(defect => defect.includes("6 minutes")));
});
