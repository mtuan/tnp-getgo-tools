import assert from "node:assert/strict";
import test from "node:test";
import { pairQuestions, pairTotals, wordSimilarity } from "../src/features/topics/domain/quiz-compare.js";

test("two versions of a paper pair by their words, whatever their order", () => {
  const left = [
    { text: "How many balloons does Pablo have? ![](asset:a.png)", answer: "4" },
    { text: "Which key fits the lock?", answer: "B" },
    { text: "What is 2 + 3?", answer: "5" },
  ];
  const right = [
    { text: "Which key fits the lock ?", answer: "C" },
    { text: "How many balloons does Pablo have? ![](asset:other.png)", answer: "4" },
    { text: "A brand new question about cats", answer: "1" },
  ];
  assert.equal(wordSimilarity("Đường thẳng", "duong THANG!"), 1);
  const rows = pairQuestions(left, right);
  assert.deepEqual(rows.map(row => [row.left, row.right, row.state]),
    [[0, 1, "same"], [1, 0, "answer"], [2, undefined, "left"], [undefined, 2, "right"]]);
  // The lock question is the same one with another answer.
  const lock = rows.find(row => row.left === 1)!;
  assert.equal(lock.right, 0);
  assert.equal(lock.state, "answer");
  assert.deepEqual(pairTotals(rows), { same: 1, text: 0, answer: 1, left: 1, right: 1 });
});
