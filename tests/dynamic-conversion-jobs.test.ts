import assert from "node:assert/strict";
import test from "node:test";
import { parseDynamicConversionRequest, withConversionNote } from "../src/features/ai/main/dynamic-conversion-jobs.js";
import type { CompetitionQuestionV2 } from "../src/features/topics/domain/content-v2.js";
import type { AiMigrationJob } from "../src/shared/domain/models.js";
import { overlappingConversionHandled, withConversionQuestionLock } from "../src/features/ai/main/dynamic-conversion-coordination.js";

test("overlapping conversion workers share recorded progress before spending quota", async () => {
  const question = "cadet/2020/q12";
  const job = (id: string, createdAt: string) => ({
    id, createdAt, scope: "convert-dynamic", manifestPath: "/repo/content-v3", context: { convertDone: [] },
  }) as unknown as AiMigrationJob;
  const first = job("first", "2026-12-18T00:00:00Z");
  const second = job("second", "2026-12-18T00:01:00Z");
  const jobs = [first, second];
  let providerCalls = 0;
  const run = (current: AiMigrationJob) => withConversionQuestionLock("/repo", question, async () => {
    if (overlappingConversionHandled(current, jobs, question)) return;
    providerCalls++;
    await Promise.resolve();
    current.context.convertDone = [question];
  });
  await Promise.all([run(first), run(second)]);
  assert.equal(providerCalls, 1);
  assert.deepEqual(first.context.convertDone, [question]);
  assert.deepEqual(second.context.convertDone, []);
  first.finishedAt = "2026-12-18T00:02:00Z";
  const retry = job("retry", "2026-12-18T00:03:00Z");
  await run(retry);
  assert.equal(providerCalls, 2);
});

test("dynamic conversion requests need quizzes and a provider, and drop duplicate quizzes", () => {
  const request = parseDynamicConversionRequest({
    title: "Grade 5", route: "/v2/topics/content-v3/grade-5", provider: "codex",
    quizzes: [{ topicId: "amc", quizId: "y2020", title: "AMC 2020" }, { topicId: "amc", quizId: "y2020", title: "AMC 2020" }],
  });
  assert.equal(request.quizzes.length, 1);
  assert.equal(request.provider, "codex");
  assert.throws(() => parseDynamicConversionRequest({ title: "x", route: "", provider: "gpt", quizzes: [{ topicId: "a", quizId: "b", title: "c" }] }));
  assert.throws(() => parseDynamicConversionRequest({ title: "x", route: "", provider: "auto", quizzes: [{ topicId: "../etc", quizId: "a", title: "a" }] }));
});

test("the conversion note sits beside a person's own Dynamic panel note and is cleared once converted", () => {
  const base = { aiInstruction: { panelNotes: { dynamic: "Check the units." }, updatedAt: "2026-01-01T00:00:00.000Z" } } as CompetitionQuestionV2;
  const noted = withConversionNote(base, "Kept as a fixed question. The picture shows the counts.");
  assert.equal(noted.aiInstruction?.panelNotes?.dynamic, "Check the units.\nConvert to dynamic: Kept as a fixed question. The picture shows the counts.");
  const renoted = withConversionNote({ ...base, ...noted } as CompetitionQuestionV2, "Could not generate.");
  assert.equal(renoted.aiInstruction?.panelNotes?.dynamic, "Check the units.\nConvert to dynamic: Could not generate.");
  const cleared = withConversionNote({ ...base, ...renoted } as CompetitionQuestionV2, undefined);
  assert.equal(cleared.aiInstruction?.panelNotes?.dynamic, "Check the units.");
  const onlyOurs = withConversionNote({} as CompetitionQuestionV2, "Kept fixed.");
  assert.equal(withConversionNote({ ...onlyOurs } as CompetitionQuestionV2, undefined).aiInstruction, undefined);
  assert.equal(withConversionNote({} as CompetitionQuestionV2, undefined).aiInstruction, undefined);
});

test("a retry redoes only flagged and failed questions in finished quizzes, and unfinished quizzes in full", async () => {
  const { dynamicConversionContext, dynamicConversionRetryRequest, hasDynamicConversionRedo } = await import("../src/features/ai/main/dynamic-conversion-jobs.js");
  const request = parseDynamicConversionRequest({ title: "Pre-Ecolier", route: "/v2/topics/content-v3/x", provider: "auto", quizzes: [
    { topicId: "ikmc", quizId: "y2025", title: "2025" }, { topicId: "ikmc", quizId: "y2009", title: "2009" }, { topicId: "ikmc", quizId: "y2011", title: "2011" },
  ] });
  const job = { id: "j", scope: "convert-dynamic", status: "cancelled", context: dynamicConversionContext(request) } as never as import("../src/shared/domain/models.js").AiMigrationJob;
  const tasks = job.context.jobTasks as Array<{ status: string; details: string[] }>;
  tasks[0].status = "failed"; tasks[0].details = ["5 converted · 7 already dynamic · 4 flagged · 2 failed", "q2 flagged: fixed pictures.", "q4 converted.", "q5 failed: mismatch."];
  tasks[1].status = "completed"; tasks[1].details = ["1 converted · 0 already dynamic · 0 flagged · 0 failed", "q1 converted."];
  assert.equal(hasDynamicConversionRedo(job), true);
  const retry = dynamicConversionRetryRequest(job);
  assert.deepEqual(retry.quizzes.map(quiz => quiz.quizId), ["y2025", "y2011"]);
  assert.deepEqual(retry.questions, ["ikmc/y2025/q2", "ikmc/y2025/q5"]);
  assert.equal(retry.skip, undefined);
  // Questions already handled, also in an unfinished quiz, are never redone; flagged and failed ones are.
  job.context.convertDone = ["ikmc/y2025/q2", "ikmc/y2025/q4", "ikmc/y2025/q5", "ikmc/y2011/q1"];
  job.context.convertRedo = ["ikmc/y2025/q2"];
  const again = dynamicConversionRetryRequest(job);
  assert.deepEqual(again.skip, ["ikmc/y2025/q4", "ikmc/y2011/q1"]);
  const parsed = parseDynamicConversionRequest(JSON.parse(JSON.stringify(again)));
  assert.deepEqual(parsed.skip, again.skip);
});

test("quizzes converted at once are kept between 1 and 4 and carried into a retry", () => {
  const base = { title: "x", route: "", provider: "auto", quizzes: [{ topicId: "a", quizId: "b", title: "c" }] };
  assert.equal(parseDynamicConversionRequest({ ...base, quizConcurrency: 9 }).quizConcurrency, 4);
  assert.equal(parseDynamicConversionRequest({ ...base, quizConcurrency: 0 }).quizConcurrency, 1);
  assert.equal(parseDynamicConversionRequest(base).quizConcurrency, undefined);
});

test("a retry also reruns finished quizzes that skipped unreviewed questions, without redoing what was handled", async () => {
  const { dynamicConversionContext, dynamicConversionRetryRequest, hasDynamicConversionRedo } = await import("../src/features/ai/main/dynamic-conversion-jobs.js");
  const request = parseDynamicConversionRequest({ title: "Ecolier", route: "/x", provider: "auto", quizzes: [
    { topicId: "ikmc", quizId: "e2012", title: "2012 Euro" }, { topicId: "ikmc", quizId: "e2013", title: "2013" },
  ] });
  const job = { id: "j", scope: "convert-dynamic", status: "completed", context: dynamicConversionContext(request) } as never as import("../src/shared/domain/models.js").AiMigrationJob;
  const tasks = job.context.jobTasks as Array<{ status: string; details: string[] }>;
  tasks[0].status = "completed"; tasks[0].details = ["1 converted · 0 already dynamic · 1 flagged · 0 failed · 22 not reviewed, skipped", "q1 converted.", "q2 flagged: fixed."];
  tasks[1].status = "completed"; tasks[1].details = ["3 converted · 0 already dynamic · 0 flagged · 0 failed", "q1 converted."];
  job.context.convertDone = ["ikmc/e2012/q1", "ikmc/e2012/q2", "ikmc/e2013/q1"];
  assert.equal(hasDynamicConversionRedo(job), true);
  const retry = dynamicConversionRetryRequest(job);
  assert.deepEqual(retry.quizzes.map(quiz => quiz.quizId), ["e2012"]);
  assert.equal(retry.questions, undefined);
  assert.deepEqual(retry.skip, ["ikmc/e2012/q1", "ikmc/e2013/q1"]);
});
