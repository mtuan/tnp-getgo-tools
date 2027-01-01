import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NativeDeploymentJobManager } from "../src/features/deployment/main/native-deployment-jobs.js";

const job = (id: string, status: string, finishedAt: string, extra = {}) => ({
  id, kind: "deploy", component: "mobile-ios", operation: "deploy", target: "development", name: id, description: "",
  status, completed: 0, total: 4, createdAt: finishedAt, finishedAt, logs: [], version: "1.1.5", buildNumber: id, ...extra,
});

test("last publish and last failure come from stored jobs and survive clearing them", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-native-history-"));
  await fs.writeFile(path.join(directory, "native-deployment-jobs.json"), JSON.stringify([
    job("4", "cancelled", "2026-12-31T04:00:00.000Z"),
    job("3", "completed", "2026-12-31T03:00:00.000Z"),
    job("2", "failed", "2026-12-31T02:00:00.000Z", { error: "Archive failed" }),
    job("1", "completed", "2026-12-31T01:00:00.000Z"),
  ]));
  const manager = new NativeDeploymentJobManager(directory, directory);
  const check = (history: Awaited<ReturnType<typeof manager.runHistory>>) => {
    assert.equal(history.length, 1);
    assert.equal(history[0].lastSuccess?.buildNumber, "3");
    assert.equal(history[0].lastFailure?.buildNumber, "2");
    assert.equal(history[0].lastFailure?.error, "Archive failed");
  };
  check(await manager.runHistory());
  await manager.clearFinished();
  assert.deepEqual(await manager.list(), []);
  check(await new NativeDeploymentJobManager(directory, directory).runHistory());
});
