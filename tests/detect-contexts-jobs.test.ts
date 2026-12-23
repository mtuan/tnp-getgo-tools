import assert from "node:assert/strict";
import test from "node:test";
import type { ContentV2Question } from "../src/features/topics/domain/content-v2.js";
import { forEachConcurrently, parseDetectContextsRequest, planDetectedContexts } from "../src/features/ai/main/detect-contexts-jobs.js";

const lead = "Use the following information for questions 22 to 24. France won the 2018 World Cup.";
const question = (number: number, en: string, extra: Record<string, unknown> = {}) => ({
  schemaVersion: 2, id: `q${number}`, order: number - 1, type: "competition-question", status: "pending",
  text: { en, vi: `VI ${en}` }, assets: [], answer: { type: "input", correct: "1" }, ...extra,
}) as unknown as ContentV2Question;
const quiz = [question(21, "Q21"), question(22, `${lead}\nHow many goals did France score?`, { assets: ["asset:table.png"] }),
  question(23, "Who won?"), question(24, "Who lost?"), question(25, "Q25")];
const detected = (overrides: Record<string, unknown> = {}) => ({
  key: "FIFA 2018", text_en: lead, text_vn: "", images: ["asset:table.png", "asset:invented.png"],
  questions: [
    { questionId: "q22", text_en: "How many goals did France score?", text_vn: "VI How many goals did France score?", assets: [] },
    { questionId: "q23", text_en: "Who won? And a lot of extra invented text that is longer", text_vn: "", assets: ["asset:invented.png"] },
    { questionId: "q24", text_en: "Who lost?", text_vn: "VI Who lost?", assets: [] },
  ],
  ...overrides,
});

test("a detected lead-in becomes a context before its first question; question texts only lose the lead-in", () => {
  const { planned, notes } = planDetectedContexts(quiz, [detected()]);
  assert.deepEqual(notes, []);
  assert.equal(planned.length, 1);
  const [plan] = planned;
  assert.equal(plan.id, "ctx-fifa-2018");
  assert.equal(plan.order, 20.5);
  assert.deepEqual(plan.context.images, ["asset:table.png"]);
  assert.deepEqual(plan.updates.map(update => update.question.id), ["q22", "q23", "q24"]);
  assert.equal(plan.updates[0].text_en, "How many goals did France score?");
  assert.deepEqual(plan.updates[0].assets, []);
  // A text that grew keeps the original; an invented image is dropped.
  assert.equal(plan.updates[1].text_en, "Who won?");
  assert.deepEqual(plan.updates[1].assets, []);
  assert.equal(plan.updates[1].text_vn, "VI Who won?");
});

test("lead-ins touching reviewed questions, single questions or claimed questions are left alone", () => {
  const reviewed = quiz.map(item => item.id === "q23" ? { ...item, reviewStages: { static: true } } as ContentV2Question : item);
  assert.match(planDetectedContexts(reviewed, [detected()]).notes[0], /q23 already reviewed/);
  assert.match(planDetectedContexts(quiz, [detected({ questions: [detected().questions[0]] })]).notes[0], /at least two questions/);
  const twice = planDetectedContexts(quiz, [detected(), detected({ key: "again" })]);
  assert.equal(twice.planned.length, 1);
  assert.match(twice.notes[0], /Ignored lead-in again/);
});

test("the job request needs quizzes and a provider", () => {
  assert.throws(() => parseDetectContextsRequest({ title: "ITMC", route: "/", provider: "auto", quizzes: [] }));
  assert.equal(parseDetectContextsRequest({ title: "ITMC", route: "/v2", provider: "auto", mode: "fix",
    quizzes: [{ topicId: "itmc", quizId: "q-2019", title: "2019" }] }).mode, "fix");
  assert.deepEqual(parseDetectContextsRequest({ title: " ITMC ", route: "/v2", provider: "auto",
    quizzes: [{ topicId: "itmc", quizId: "q-2019", title: "2019" }, { topicId: "itmc", quizId: "q-2019", title: "2019" }] }).quizzes.length, 1);
});

test("questions run a few at a time, and an outage stops new ones after the running ones finish", async () => {
  let running = 0, most = 0;
  const done: number[] = [];
  const solve = (failAt?: number) => async (item: number) => {
    running += 1; most = Math.max(most, running);
    await new Promise(resolve => setTimeout(resolve, 5));
    running -= 1;
    if (item === failAt) throw new Error("usage limit");
    done.push(item);
  };
  await forEachConcurrently([1, 2, 3, 4, 5, 6, 7], 3, solve(), () => false);
  assert.equal(most, 3);
  assert.deepEqual([...done].sort(), [1, 2, 3, 4, 5, 6, 7]);
  done.length = 0;
  await assert.rejects(forEachConcurrently([1, 2, 3, 4, 5, 6, 7], 3, solve(1), () => false), /usage limit/);
  assert.equal(running, 0);
  assert.ok(done.length < 6);
});
