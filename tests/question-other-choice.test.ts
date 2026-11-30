import assert from "node:assert/strict";
import test from "node:test";
import {
  detectOtherChoiceKey,
  normalizeOtherChoiceAnswer,
} from "../src/features/quiz-editor/domain/question-other-choice";

test("detects English and Vietnamese catch-all choices", () => {
  assert.equal(detectOtherChoiceKey({ choices: { A: 3, E: "None of the above" } }), "E");
  assert.equal(detectOtherChoiceKey({ choices: { A: 3, E: "Tất cả các đáp án trên" } }), "E");
  assert.equal(detectOtherChoiceKey({ choices: { A: 3, E: "None of the above / Không có đáp án nào ở trên" } }), "E");
});

test("repairs a missing or incorrect otherChoiceKey", () => {
  assert.deepEqual(
    normalizeOtherChoiceAnswer({ choices: { A: 3, E: "None of the above" } }),
    { choices: { A: 3, E: "None of the above" }, otherChoiceKey: "E" },
  );
  assert.equal(
    normalizeOtherChoiceAnswer({ choices: { A: 3, E: "None of the above" }, otherChoiceKey: "A" }).otherChoiceKey,
    "E",
  );
});

test("preserves an explicitly selected valid other choice", () => {
  assert.equal(
    normalizeOtherChoiceAnswer({
      choices: { A: "Aaron", B: "Bertha", C: "Cindy", D: "None of them" },
      otherChoiceKey: "D",
    }).otherChoiceKey,
    "D",
  );
  assert.equal(
    normalizeOtherChoiceAnswer({
      choices: { A: "Alpha", D: "A custom fallback" },
      otherChoiceKey: "D",
    }).otherChoiceKey,
    "D",
  );
});

test("does not infer an other choice from unregistered text", () => {
  assert.equal(
    normalizeOtherChoiceAnswer({
      choices: { A: "Aaron", B: "Bertha", C: "Cindy", D: "None of them" },
    }).otherChoiceKey,
    undefined,
  );
});

test("does not guess when catch-all detection is ambiguous", () => {
  const answer = { choices: { D: "All of the above", E: "None of the above" } };
  assert.equal(detectOtherChoiceKey(answer), undefined);
  assert.equal(normalizeOtherChoiceAnswer(answer).otherChoiceKey, undefined);
});

