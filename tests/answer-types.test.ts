import assert from "node:assert/strict"
import test from "node:test"
import { answerTypeDefinitions, staticAnswerType } from "../src/features/quiz-editor/domain/answer-types.js"

test("static answer editor exposes single input, nested questions, multiple answers, pick in order, choice, and image", () => {
  assert.deepEqual(answerTypeDefinitions.map(definition => definition.id), ["input", "multiple_input", "multiple_answer", "order", "choice", "image"])
})

test("stored answer aliases resolve to the supported editor type", () => {
  assert.equal(staticAnswerType("input"), "input")
  assert.equal(staticAnswerType("numeric"), "input")
  assert.equal(staticAnswerType("multiple_input"), "multiple_input")
  assert.equal(staticAnswerType("multiple_answer"), "multiple_answer")
  assert.equal(staticAnswerType("text_choice"), "choice")
  assert.equal(staticAnswerType("multiple_choice"), "choice")
  assert.equal(staticAnswerType("future_answer", true), "choice")
  assert.equal(staticAnswerType("image"), "image")
})
