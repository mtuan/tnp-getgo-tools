import assert from "node:assert/strict";
import test from "node:test";
import { dynamicVariantDefects } from "../src/features/quiz-editor/domain/dynamic-variant-checks.js";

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
