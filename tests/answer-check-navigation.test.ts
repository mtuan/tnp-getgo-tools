import assert from "node:assert/strict";
import test from "node:test";
import { answerCheckNavigationItems, nextPendingAnswerCheck } from "../src/features/topics/pages/quiz-manager/answer-check-navigation.js";

const copy = { suggested: "Suggestion", unchanged: "No change", changedAnswer: "Changed", changedAnswerHint: "Hint" };
const states = ["pending", "pending", "reviewed", "suggested", "unchanged", "unchecked", "pending", "reviewed"];
const questions = states.map((state, index) => ({ id: `q${index}`, label: `Question ${index}`, reviewed: state === "reviewed" || state === "suggested" }));
const entries = states.flatMap((state, index) => state === "unchecked" ? [] : [{ questionId: `q${index}`, needsReview: state === "pending",
  suggestion: state === "suggested", changedAnswer: [1, 2, 3].includes(index), revision: "", versions: [] }]);

test("the next pending question skips reviewed, suggested, unchanged and unchecked ones", () => {
  assert.equal(nextPendingAnswerCheck(questions, entries, 0, copy), 1);
  assert.equal(nextPendingAnswerCheck(questions, entries, 1, copy), 6);
  assert.deepEqual(answerCheckNavigationItems(questions, entries, 0, copy).map(item => item.value), ["0", "1", "2", "3", "4", "6", "7"]);
});

test("a changed answer is highlighted before and after its review, without changing which question is pending", () => {
  const items = answerCheckNavigationItems(questions, entries, 0, copy);
  assert.deepEqual(items.filter(item => item.highlight).map(item => [item.value, item.reviewed, item.highlight]),
    [["1", false], ["2", true], ["3", true]].map(([value, reviewed]) => [value, reviewed, { label: "Changed", title: "Hint" }]));
});

test("with no pending question after it, the shown one stays, even when an earlier one is pending", () => {
  assert.equal(nextPendingAnswerCheck(questions, entries, 6, copy), undefined);
});
