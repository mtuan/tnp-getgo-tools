import assert from "node:assert/strict";
import test from "node:test";
import { parseAnswerVerificationRequest, questionHasImages } from "../src/features/ai/main/answer-verification-jobs.js";

test("answer verification requests need quizzes, a provider and a scope, and drop duplicate quizzes", () => {
  const request = parseAnswerVerificationRequest({
    title: "Grade 5", route: "/v2/topics/content-v3/grade-5", provider: "claude-code", scope: "images",
    quizzes: [
      { topicId: "amc", quizId: "y2020", title: "AMC 2020" },
      { topicId: "amc", quizId: "y2020", title: "AMC 2020" },
    ],
  });
  assert.equal(request.quizzes.length, 1);
  assert.equal(request.provider, "claude-code");
  assert.throws(() => parseAnswerVerificationRequest({ title: "x", route: "", provider: "gpt", scope: "all", quizzes: [] }));
  assert.throws(() => parseAnswerVerificationRequest({ title: "x", route: "", provider: "auto", scope: "all",
    quizzes: [{ topicId: "../etc", quizId: "a", title: "a" }] }));
});

test("image scope covers body images, image choices and inline images in wording or choices", () => {
  const text = { text_en: "What is 2 + 2?", text_vn: "2 + 2 bằng mấy?" };
  assert.equal(questionHasImages({ ...text, image_datas: [], answer: { type: "choice", choices: { A: 4, B: 5 }, correct: "A" } }), false);
  assert.equal(questionHasImages({ ...text, image_datas: ["asset:figure.png"], answer: { choices: { A: 4 } } }), true);
  assert.equal(questionHasImages({ ...text, image_datas: [], answer: { choices: { A: "asset:a.png" } } }), true);
  assert.equal(questionHasImages({ ...text, image_datas: [], answer: { choices: { A: "See ![shape](asset:a.png)" } } }), true);
  assert.equal(questionHasImages({ ...text, text_en: "Look ![x](asset:x.png)", image_datas: [], answer: { choices: { A: 1 } } }), true);
});
