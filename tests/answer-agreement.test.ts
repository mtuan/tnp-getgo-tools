import assert from "node:assert/strict";
import test from "node:test";
import { explanationMissesAnswer, sameAnswer } from "../src/features/ai/domain/answer-agreement.js";

test("answers match across formatting and a unit on one side", () => {
  for (const [left, right] of [["21 minutes", "21"], ["$\\frac{60}{11}$", "60/11"], ["10,000", "10000"], ["2:00 PM", "2:00 pm"], ["A", "a"]])
    assert.equal(sameAnswer(left, right), true, `${left} / ${right}`);
  for (const [left, right] of [["39", "27"], ["21 minutes", "21 hours"], ["1.5", "15"], ["15, 113", "15"], ["A", "B"], ["2:00 PM", "2"]])
    assert.equal(sameAnswer(left, right), false, `${left} / ${right}`);
});

test("an explanation that works out another value is caught", () => {
  assert.equal(explanationMissesAnswer("- Tổng cộng có 9 + 30 = 39 hình chữ nhật.\n\nĐáp án là 27.", "27"), true);
  assert.equal(explanationMissesAnswer("- 9 + 30 = 39\n\nThe answer is 39.", "27"), true);
  assert.equal(explanationMissesAnswer("- Choice B fits.\n\nThe answer is B.", "A"), true);
  assert.equal(explanationMissesAnswer("- 9 + 30 = 39\n\nThe answer is 39.", "39"), false);
  assert.equal(explanationMissesAnswer("- 9801 + 199 = 10,000\n\nThe answer is 10000.", "10000"), false);
  assert.equal(explanationMissesAnswer("- Only two pictures match.\n\nThe answer is 2.", "2"), false);
  assert.equal(explanationMissesAnswer("- 80,000 × 100 = 8,000,000. Count six zeros.\n\nThe answer is 6.", "6"), false);
  assert.equal(explanationMissesAnswer("- 105 + 8 = 113\n\nThe answer is 15, 113.", "15, 113"), false);
  assert.equal(explanationMissesAnswer("- 3 + 4 = 7\n\nThe answer is C.", "C"), false);
  assert.equal(explanationMissesAnswer("- The next Saturday is the 9th.\n\nThe answer is Sunday.", "Sunday"), false);
});

test("the conclusion names a value and its letter, and the closing check does not count as a step", () => {
  const text = (steps: string, last: string) => `Intro.\n\n${steps}\n\n${last}`;
  assert.equal(explanationMissesAnswer(text("- 14 + 16 = 30.\n- Check: 30 + 16 − 32 = 14.", "Đáp án là 30 (D)."), "D"), false);
  assert.equal(explanationMissesAnswer(text("- 14 + 16 = 30.", "The answer is 30 (C)."), "D"), true);
  assert.equal(explanationMissesAnswer(text("- It matches.", "Đáp án là hình D."), "D"), false);
  assert.equal(explanationMissesAnswer(text("- It matches.", "The answer is picture C."), "D"), true);
  assert.equal(explanationMissesAnswer(text("- 14 + 16 = 30.\n- Kiểm tra: 27 + 3 = 30.", "Đáp án là 27."), "27"), true);
  assert.equal(explanationMissesAnswer(text("- Check 25: no.\n- Check 27: yes.", "The answer is 27."), "27"), false);
});
