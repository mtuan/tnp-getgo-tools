import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quizQuestionPageRoute } from "../src/features/v2/domain/quiz-question-page-route.js";
import { findQuestionIndexByRouteKey } from "../src/features/topics/domain/shared-context.js";

const quiz = "/v2/topics/content-v3/IKMC/ikmc-main-pre-ecolier/quizzes/ikmc-pre-ecolier-2024";

test("deprecated per-question V3 pages open the question on its quiz page", () => {
  assert.equal(quizQuestionPageRoute(`${quiz}/q10`), `${quiz}?tab=static&question=q10`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q10/static`), `${quiz}?tab=static&question=q10`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q3/dynamic?aiJob=abc`), `${quiz}?tab=dynamic&question=q3&aiJob=abc`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q07`, "dynamic"), `${quiz}?tab=dynamic&question=q07`);
  assert.equal(quizQuestionPageRoute(`${quiz}/q2-duplicate-3`), `${quiz}?tab=static&question=q2-duplicate-3`);
  assert.equal(quizQuestionPageRoute(`${quiz}/12`), `${quiz}?tab=static&question=12`);
});

test("a context's per-question page opens the quiz page at that context", () => {
  const route = "/v2/topics/content-v3/IKLC/Main%20Round/iklc-main-student/quizzes/iklc-student-2022";
  assert.equal(quizQuestionPageRoute(`${route}/ctx-ugly-history-of-tea`), `${route}?tab=static&question=ctx-ugly-history-of-tea`);
  assert.equal(quizQuestionPageRoute(`${route}/ctx-ugly-history-of-tea/dynamic?aiJob=j1`),
    `${route}?tab=dynamic&question=ctx-ugly-history-of-tea&aiJob=j1`);
});

test("the quiz page finds a question by its file id, its number or its context letter", () => {
  const records = [{ kind: "context", question_no: 0.5 }, { question_no: 1 }, { question_no: 2 }, { question_no: 3 }];
  const stored = [{ id: "ctx-tea", order: -0.5 }, { id: "q1", order: 0 }, { id: "q2-duplicate-2", order: 1 }, { id: "q3", order: 2 }];
  assert.equal(findQuestionIndexByRouteKey(records, "ctx-tea", stored), 0);
  assert.equal(findQuestionIndexByRouteKey(records, "A", stored), 0);
  assert.equal(findQuestionIndexByRouteKey(records, "q2-duplicate-2", stored), 2);
  assert.equal(findQuestionIndexByRouteKey(records, "q3", stored), 3);
  assert.equal(findQuestionIndexByRouteKey(records, "q3"), 3);
  assert.equal(findQuestionIndexByRouteKey(records, "2", stored), 2);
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
