import assert from "node:assert/strict";
import test from "node:test";
import { adjacentQuestionValue, questionStepShortcut, reviewAdvanceRequested, withQuestionStepShortcut } from "../src/shared/ui/question-navigation.js";

const items = [
  { value: "q1", reviewed: false }, { value: "q2", reviewed: true },
  { value: "q3", reviewed: true }, { value: "q4", reviewed: false },
  { value: "q5", reviewed: true },
];
test("ordinary arrows move one question regardless of review state", () => {
  assert.equal(adjacentQuestionValue(items, "q1", 1), "q2");
  assert.equal(adjacentQuestionValue(items, "q4", -1), "q3");
});
test("unreviewed navigation skips reviewed questions in either direction", () => {
  assert.equal(adjacentQuestionValue(items, "q1", 1, true), "q4");
  assert.equal(adjacentQuestionValue(items, "q4", -1, true), "q1");
  assert.equal(adjacentQuestionValue(items, "q3", 1, true), "q4");
});
test("unreviewed navigation stops at boundaries instead of wrapping or falling back", () => {
  assert.equal(adjacentQuestionValue(items, "q4", 1, true), undefined);
  assert.equal(adjacentQuestionValue(items, "q1", -1, true), undefined);
  assert.equal(adjacentQuestionValue(items, "missing", 1, true), undefined);
  assert.equal(adjacentQuestionValue([], "q1", 1, true), undefined);
});

test("review navigation advances only when a platform command modifier is held", () => {
  assert.equal(reviewAdvanceRequested({ metaKey: true, ctrlKey: false }), true);
  assert.equal(reviewAdvanceRequested({ metaKey: false, ctrlKey: true }), true);
  assert.equal(reviewAdvanceRequested({ metaKey: false, ctrlKey: false }), false);
});

test("Cmd or Ctrl with left and right steps between questions, other arrows and text selection do not", () => {
  const key = { key: "ArrowRight", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  assert.equal(questionStepShortcut({ ...key, metaKey: true }), 1);
  assert.equal(questionStepShortcut({ ...key, key: "ArrowLeft", ctrlKey: true }), -1);
  assert.equal(questionStepShortcut(key), undefined);
  assert.equal(questionStepShortcut({ ...key, metaKey: true, shiftKey: true }), undefined);
  assert.equal(questionStepShortcut({ ...key, key: "ArrowDown", metaKey: true }), undefined);
  assert.equal(withQuestionStepShortcut("Next question", 1, "MacIntel"), "Next question (⌘→)");
  assert.equal(withQuestionStepShortcut("Previous question", -1, "Win32"), "Previous question (Ctrl+←)");
});
