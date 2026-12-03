import assert from "node:assert/strict";
import test from "node:test";
import {
  detectOtherChoiceKey,
  normalizeGeneratedOtherChoice,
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

test("marks a source catch-all while preserving its wording, order, and answer key", () => {
  const answer = {
    type: "text_choice",
    choices: { A: "40 cm", B: "48 cm", C: "60 cm", D: "It is impossible to determine" },
    correct: "C",
  };
  const generated = { question: { answer } };
  assert.deepEqual(normalizeGeneratedOtherChoice(generated), {
    question: { answer: { ...answer, otherChoiceKey: "D" } },
  });
  assert.equal(detectOtherChoiceKey({ choices: { A: "2", B: "Impossible to tell." } }), "B");
  assert.equal(detectOtherChoiceKey({ choices: { A: "2", B: "Cannot be determined/không xác định được" } }), "B");
  assert.equal(detectOtherChoiceKey({ choices: { A: "2", B: { vi: "Không đủ dữ kiện." } } }), "B");
  assert.equal(detectOtherChoiceKey({ choices: { A: "2", B: "Some other number" } }), "B");
  assert.equal(detectOtherChoiceKey({ choices: { A: "Ben cannot drive/Ben không thể lái xe", B: "Chris can drive" } }), undefined);
});
