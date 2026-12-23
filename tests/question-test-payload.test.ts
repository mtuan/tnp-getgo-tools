import assert from "node:assert/strict";
import test from "node:test";
import { checkAnswer } from "@tnp/getgo-logics/domain";
import type { RuntimeQuestion } from "../src/features/quiz-editor/components/question-service";
import { isAnswerComplete, questionTestPayload } from "../src/features/quiz-editor/components/question-test-payload";

const question = (answer: Record<string, unknown>) =>
  ({ question_no: 4, text_en: "Question", answer }) as unknown as RuntimeQuestion;
const isRight = (answer: Record<string, unknown>, entered: string) => {
  return checkAnswer(questionTestPayload(question(answer)), entered).correct;
};

test("a tested question is checked as in the GetGo app", () => {
  const choice = { type: "choice", correct: "B", choices: { A: "1", B: "2" } };
  assert.equal(isRight(choice, "B"), true);
  assert.equal(isRight(choice, "A"), false);
  assert.equal(isRight({ type: "input", correct: "12", inputType: "number" }, " 12 "), true);
  assert.equal(isRight({ type: "input", correct: "12", inputType: "number" }, ""), false);
  assert.equal(isRight({ type: "multiple_answer", correct: ["1", "2"], inputType: "number" }, '["2","1"]'), true);
  const parts = { type: "multiple_input", correct: ["1", "x"], inputs: [{ question_en: "a", inputType: "number" }, { question_en: "b" }] };
  assert.equal(isRight(parts, '["1","x"]'), true);
  assert.equal(isRight(parts, '["1","y"]'), false);
});

test("a verifier decides, so an answer other than the sample can be right", () => {
  const answer = { type: "multiple_answer", correct: ["1", "4"], inputType: "number", orderRequired: true,
    verify: { $type: "function", source: "([a, b]) => a + b === 5" } };
  assert.equal(isRight(answer, '["2","3"]'), true);
  assert.equal(isRight(answer, '["2","2"]'), false);
});

test("a generated fraction choice keeps its value", () => {
  const payload = questionTestPayload(question({ type: "choice", correct: "A", choices: { A: { n: 1, d: 2, value: 0.5 }, B: "1" } }));
  assert.equal(payload.choices?.length, 2);
  assert.ok(payload.choices?.[0]?.value);
});

test("an answer can be submitted only when nothing is left empty", () => {
  assert.equal(isAnswerComplete("12"), true);
  assert.equal(isAnswerComplete('["1","2"]', 2), true);
  assert.equal(isAnswerComplete(" "), false);
  assert.equal(isAnswerComplete('["1",""]', 2), false);
});
