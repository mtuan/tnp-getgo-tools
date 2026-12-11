import assert from "node:assert/strict";
import test from "node:test";
import { requestsStaticQuestionEdit } from "../src/features/ai/domain/static-question-edit-intent.js";

test("requires the user to name the static question target", () => {
  assert.equal(requestsStaticQuestionEdit("Fix the static question with the correct answer."), true);
  assert.equal(requestsStaticQuestionEdit("Make the static answer correct."), true);
  assert.equal(requestsStaticQuestionEdit("Sửa đáp án tĩnh cho đúng."), true);
  assert.equal(requestsStaticQuestionEdit("/fix-static the answer and explanation disagree"), true);
  assert.equal(requestsStaticQuestionEdit("/verify-answer"), true);
  assert.equal(requestsStaticQuestionEdit("/verify-answers"), false);
  assert.equal(requestsStaticQuestionEdit("/latex fix static first"), true);
  assert.equal(requestsStaticQuestionEdit("/latex convert the static to LaTeX"), true);
  assert.equal(requestsStaticQuestionEdit("/fix-statics"), false);
  assert.equal(requestsStaticQuestionEdit("/latex convert the dynamic formula"), false);
  assert.equal(requestsStaticQuestionEdit("Fix the dynamic code choices."), false);
  assert.equal(requestsStaticQuestionEdit("Regenerate dynamic code from static."), false);
});
