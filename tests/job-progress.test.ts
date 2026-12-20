import assert from "node:assert/strict";
import test from "node:test";
import type { BackgroundJob, DeploymentJobReportStep } from "../src/shared/domain/models.js";
import { jobProgress, taskProgress } from "../src/features/jobs/domain/job-progress.js";
import { trackPdfImport } from "../src/features/ai/main/pdf-import-progress.js";
import type { DynamicQuestionAiJob } from "../src/shared/domain/models.js";

const step = (id: string, status: DeploymentJobReportStep["status"], completed?: number, total?: number): DeploymentJobReportStep =>
  ({ id, label: id, status, details: [], completed, total });
const job = (steps: DeploymentJobReportStep[] | undefined, completed = 0, total = 0, status: BackgroundJob["status"] = "running") =>
  ({ id: "j", kind: "ai", name: "Job", description: "", status, completed, total, createdAt: "2026-01-01T00:00:00.000Z", cancellable: true,
    ...(steps ? { report: { operation: "run", component: "ai", startedAt: "2026-01-01T00:00:00.000Z", items: [], steps } } : {}) }) as unknown as BackgroundJob;

test("a running task with counts reports its own percent", () => {
  assert.equal(taskProgress(step("dynamic", "running", 3, 12)), 0.25);
  assert.equal(taskProgress(step("dynamic", "running")), undefined);
  assert.equal(taskProgress(step("x", "failed")), 1);
});

test("a job with several tasks averages them, counting the running task's items", () => {
  const steps = [step("a", "completed"), step("b", "completed"), step("c", "running", 5, 10), step("d", "pending"), step("e", "skipped")];
  assert.equal(jobProgress(job(steps)), 2.5 / 4);
});

test("a job without its own tasks uses completed / total, and none when the total is unknown", () => {
  assert.equal(jobProgress(job([step("operation", "running", 2, 1)], 2, 8)), 0.25);
  assert.equal(jobProgress(job([step("operation", "running", 0, 1)], 0, 0)), undefined);
  assert.equal(jobProgress(job(undefined, 0, 0, "completed")), 1);
});

test("a PDF import step keeps its count when a later message has none", async () => {
  const aiJob = { status: "running", logs: [] } as unknown as DynamicQuestionAiJob;
  const progress = trackPdfImport(aiJob, async () => {}, true);
  await progress.start("extract");
  await progress.update("Working", 4, 10);
  await progress.update("A note without counts");
  const task = aiJob.steps!.find(item => item.id === "extract")!;
  assert.equal(task.completed, 4);
  assert.equal(task.total, 10);
});
