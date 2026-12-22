import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SourcePdfSyncJobManager } from "../src/features/source-pdf-sync/main/source-pdf-sync-jobs.js";
import type { DownloadFetch, RenderPageLinks } from "../src/features/source-sites/main/browser-page-links.js";

const baseJob = {
  kind: "source-pdf-sync", route: "/v2/topics/source-sites/monsu-vn", completed: 120, total: 389, cancellable: true, pausable: true,
  retryable: false, createdAt: "2026-12-21T03:41:10.481Z", startedAt: "2026-12-21T03:41:10.483Z",
};

test("a job running when Tools stopped continues under the same id instead of a new job", async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), "source-pdf-sync-jobs-"));
  const running = {
    ...baseJob, id: "job-running", name: "Download source files", description: "389 files from monsu.vn", status: "running", progressLabel: "Saved a.pdf",
    download: { siteId: "monsu-vn", urls: ["https://monsu.vn/a.pdf"] }, logs: [{ timestamp: baseJob.startedAt, stream: "stdout", message: "Saved a.pdf" }],
    report: { operation: "run", component: "source-pdf-sync", startedAt: baseJob.startedAt, items: [], steps: [{ id: "a", label: "a.pdf", status: "running", startedAt: baseJob.startedAt, details: [] }] },
  };
  const paused = { ...baseJob, id: "job-paused", name: "Scan source sites", description: "itmc.vn", status: "paused", progressLabel: "Paused", scanSiteIds: ["itmc-vn"], logs: [] };
  await fs.writeFile(path.join(userData, "source-pdf-sync-jobs.json"), JSON.stringify({ jobs: [running, paused] }));
  // The repository root never resolves, so a resumed job stays "running" for the test to read.
  const manager = new SourcePdfSyncJobManager(userData, () => new Promise<string>(() => undefined), (async () => []) as unknown as RenderPageLinks, (async () => new Response()) as unknown as DownloadFetch);

  const loaded = await manager.list();
  assert.equal(loaded.length, 2);
  const queued = loaded.find((job) => job.id === "job-running")!;
  assert.equal(queued.status, "queued");
  assert.equal(queued.error, undefined);
  assert.equal(queued.finishedAt, undefined);
  assert.equal(queued.createdAt, baseJob.createdAt);
  assert.equal(queued.cancellable, true);
  assert.equal(queued.retryable, false);
  assert.equal(queued.report?.steps[0].status, "pending");
  assert.deepEqual(queued.logs?.map((log) => log.message), ["Saved a.pdf", "GetGo Tools restarted; this job continues."]);
  assert.equal(loaded.find((job) => job.id === "job-paused")!.status, "paused");

  await manager.resumeInterrupted();
  const resumed = await manager.list();
  assert.deepEqual(resumed.map((job) => job.id), ["job-running", "job-paused"]);
  assert.equal(resumed[0].status, "running");
  assert.equal(resumed[0].startedAt, baseJob.startedAt);

  await manager.resume("job-paused");
  assert.equal((await manager.list()).find((job) => job.id === "job-paused")!.status, "running");
  await fs.rm(userData, { recursive: true, force: true });
});
