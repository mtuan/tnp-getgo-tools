import assert from "node:assert/strict";
import test from "node:test";
import { restoredPage } from "../src/features/topics/pages/quiz-manager/shared";
import { writePreference } from "../src/shared/ui/preferences";

test("V3 quizzes share the last tab while explicit and question links keep their meaning", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const snapshot = {
    contests: [{ id: "maths" }],
    quizzes: ["quiz-1", "quiz-2"].map(id => ({ id, key: `maths/${id}`, contest: "maths", type: "contest" })),
    contentV2: { questions: [] },
  } as never;
  const open = (route: string, dataset: "v2" | "v3" = "v3") =>
    restoredPage(snapshot, route, "topics", "v2", dataset);
  const route = "/topics/maths/quizzes/quiz-1";
  writePreference("quiz-tab:v3", "dynamic");
  assert.equal(open(route).quizTab, "dynamic");
  assert.equal(open(`${route}?tab=static`).quizTab, "review");
  assert.equal(open(`${route}?tab=questions`).quizTab, "review");
  assert.equal(open(`${route}?tab=source`).quizTab, "review");
  assert.equal(open(`${route}/q1`).quizTab, "review");
  assert.equal(open(`${route}/q1`).standaloneReview, true);
  assert.equal(open("/topics/maths/quizzes/quiz-2").quizTab, "dynamic");
  // The Answer checks tab shows one question at a time, named in the route like on the Static and Dynamic tabs.
  const checks = open(`${route}?tab=checks&question=5`);
  assert.deepEqual([checks.quizTab, checks.reviewQuestionNo], ["checks", "5"]);
  // Deprecated hidden tabs fall back to the default (remembered) tab.
  assert.equal(open(`${route}?tab=mismatches`).quizTab, "dynamic");
  assert.equal(open(`${route}?tab=code`).quizTab, "dynamic");
  assert.equal(open(`${route}?tab=code`, "v2").quizTab, "questions");
  writePreference("quiz-tab:v3", "mismatches");
  assert.equal(open("/topics/maths/quizzes/quiz-2").quizTab, "review");
  assert.equal(open(`${route}?tab=mismatches`).quizTab, "review");
  writePreference("quiz-tab:v3", "code");
  assert.equal(open(route).quizTab, "review");
  assert.equal(open(route, "v2").quizTab, "questions");
  writePreference("quiz-tab:v3", "review");
  assert.equal(open(route).quizTab, "review");
  assert.equal(open("/topics/maths/quizzes/quiz-2").quizTab, "review");
  writePreference("quiz-tab:v3", "invalid");
  assert.equal(open(route).quizTab, "review");
  values.set("getgo-tools:preference:quiz-tab:v3", "bad JSON");
  assert.equal(open(route).quizTab, "review");
});
