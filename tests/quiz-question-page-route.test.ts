import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quizQuestionPageRoute } from "../src/features/v2/domain/quiz-question-page-route.js";

const quiz = "/v2/topics/content-v3/IKMC/ikmc-main-pre-ecolier/quizzes/ikmc-pre-ecolier-2024";

test("deprecated per-question V3 pages open the question on its quiz page", () => {
  assert.equal(quizQuestionPageRoute(`${quiz}/q10`), `${quiz}?tab=static&question=10`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q10/static`), `${quiz}?tab=static&question=10`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q3/dynamic?aiJob=abc`), `${quiz}?tab=dynamic&question=3&aiJob=abc`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q07`, "dynamic"), `${quiz}?tab=dynamic&question=7`);
});

test("quiz, folder and V2 routes are left alone", () => {
  assert.equal(quizQuestionPageRoute(quiz), null);
  assert.equal(quizQuestionPageRoute(`${quiz}?tab=static&question=10`), null);
  assert.equal(quizQuestionPageRoute("/v2/topics/content-v3/IKMC/quizzes/ikmc-2024/quizzes/ikmc-2024-a"), null);
  assert.equal(quizQuestionPageRoute("/v2/topics/content/maths/quizzes/quiz-1/q3/dynamic"), null);
});

test("question jobs and app navigation never use the per-question pages", () => {
  const ipc = readFileSync(new URL("../src/features/jobs/main/background-jobs-ipc.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/app/renderer/App.tsx", import.meta.url), "utf8");
  assert.match(ipc, /questionJobRoute\(job\.input\.route/);
  assert.match(app, /const quizQuestionPage = quizQuestionPageRoute\(normalized\)/);
});
