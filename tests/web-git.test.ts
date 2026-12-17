import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { newerRemoteBranches, parsePorcelainStatus, validCommitFiles } from "../src/features/deployment/domain/web-git.js";
import { WebGitService } from "../src/features/deployment/main/web-git.js";
import { WebGitJobManager } from "../src/features/deployment/main/web-git-jobs.js";
import type { LocalWebRuntimeManager } from "../src/features/deployment/main/local-web-runtime.js";

test("parses porcelain status, skipping a rename's original path", () => {
  assert.deepEqual(parsePorcelainStatus(" M ios/Info.plist\0R  new.ts\0old.ts\0?? notes.md\0"), [
    { code: " M", path: "ios/Info.plist" },
    { code: "R ", path: "new.ts" },
    { code: "??", path: "notes.md" },
  ]);
});

test("lists remote branches newer than the current one, newest first", () => {
  const refs = [
    "origin/HEAD\x002026-12-16T10:00:00+07:00\x00A\x00s",
    "origin/main\x002026-12-15T09:00:00+07:00\x00A\x00main tip",
    "origin/feature\x002026-12-16T15:00:00+07:00\x00B\x00feature tip",
    "origin/old\x002026-09-01T00:00:00+07:00\x00A\x00old",
    "origin/current\x002026-12-17T00:00:00+07:00\x00A\x00mine",
  ].join("\n");
  assert.deepEqual(newerRemoteBranches(refs, "origin", "current", "2026-12-14T00:00:00+07:00").map((branch) => branch.name), ["feature", "main"]);
});

test("only listed changed files can be committed", () => {
  const changes = [{ code: " M", path: "src/a.ts" }];
  assert.deepEqual(validCommitFiles(["src/a.ts"], changes), ["src/a.ts"]);
  assert.throws(() => validCommitFiles([], changes));
  assert.throws(() => validCommitFiles(["../etc/passwd"], changes));
});

test("commits only chosen files, pushes, pulls and switches branch", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "web-git-"));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
  const previous = process.env.GETGO_WEB_ROOT;
  try {
    const remote = path.join(root, "remote.git");
    git(root, "init", "--bare", "-b", "main", remote);
    const clone = (name: string) => {
      const directory = path.join(root, name);
      git(root, "clone", "-q", remote, directory);
      git(directory, "config", "user.name", "Test");
      git(directory, "config", "user.email", "test@example.com");
      return directory;
    };
    const web = clone("web");
    writeFileSync(path.join(web, "package.json"), JSON.stringify({ name: "tnp-getgo-web" }));
    writeFileSync(path.join(web, "native.plist"), "prod");
    mkdirSync(path.join(web, "build"));
    writeFileSync(path.join(web, "build", "cache.json"), "1");
    writeFileSync(path.join(web, ".gitignore"), "build\n");
    git(web, "add", "-f", "build/cache.json");
    git(web, "add", ".");
    git(web, ...identity, "commit", "-qm", "init");
    git(web, "push", "-qu", "origin", "main");
    process.env.GETGO_WEB_ROOT = web;
    const service = new WebGitService(web);
    let restarts = 0;
    const localhost = { state: async () => ({ status: "online", url: "", managed: true }), restart: async () => { restarts += 1; return {}; } } as unknown as LocalWebRuntimeManager;
    const jobs = new WebGitJobManager(path.join(root, "user-data"), service, localhost);
    const runJob = async (request: Parameters<typeof jobs.start>[0]) => {
      const { id } = await jobs.start(request);
      for (;;) {
        const job = (await jobs.list()).find((item) => item.id === id)!;
        if (!["queued", "running"].includes(job.status)) return job;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };

    writeFileSync(path.join(web, "native.plist"), "dev");
    writeFileSync(path.join(web, "feature.ts"), "export {}");
    writeFileSync(path.join(web, "build", "cache.json"), "2");
    let status = await service.status();
    assert.equal(status.branch, "main");
    assert.deepEqual(status.changes.map((change) => change.path).sort(), ["build/cache.json", "feature.ts", "native.plist"]);

    const commitJob = await runJob({ operation: "commit", files: ["feature.ts", "build/cache.json"], message: "Add feature" });
    assert.equal(commitJob.status, "completed", commitJob.error);
    assert.deepEqual(commitJob.report?.steps.map((step) => step.status), ["completed", "completed"]);
    status = await service.status();
    assert.deepEqual(status.changes.map((change) => change.path), ["native.plist"]);
    assert.equal(status.ahead, 0);
    assert.equal(git(remote, "log", "-1", "--format=%s", "main"), "Add feature");

    // Someone else pushes to main and to a new branch.
    const other = clone("other");
    writeFileSync(path.join(other, "other.ts"), "1");
    git(other, "add", ".");
    git(other, "commit", "-qm", "Other change");
    git(other, "push", "-q");
    git(other, "switch", "-qc", "newer");
    writeFileSync(path.join(other, "newer.ts"), "1");
    git(other, "add", ".");
    execFileSync("git", ["commit", "-qm", "Newer branch"], { cwd: other, env: { ...process.env, GIT_COMMITTER_DATE: new Date(Date.now() + 60_000).toISOString() } });
    git(other, "push", "-qu", "origin", "newer");

    assert.equal((await runJob({ operation: "fetch" })).status, "completed");
    status = await service.status();
    assert.equal(status.behind, 1);
    assert.deepEqual(status.newerBranches.map((branch) => branch.name), ["newer"]);

    mkdirSync(path.join(web, "node_modules", ".vite"), { recursive: true });
    const pullJob = await runJob({ operation: "pull", clearViteCache: true });
    assert.deepEqual(pullJob.report?.steps.map((step) => step.id), ["pull", "cache", "restart"]);
    assert.equal(restarts, 1);
    status = await service.status();
    assert.equal(status.behind, 0);
    assert.ok(existsSync(path.join(web, "other.ts")));
    assert.ok(!existsSync(path.join(web, "node_modules", ".vite")));
    assert.deepEqual(status.changes.map((change) => change.path), ["native.plist"]);

    assert.equal((await runJob({ operation: "switch", branch: "newer", clearViteCache: false })).status, "completed");
    status = await service.status();
    assert.equal(status.branch, "newer");
    assert.equal(status.upstream, "origin/newer");
    assert.ok(existsSync(path.join(web, "newer.ts")));
    assert.deepEqual(status.changes.map((change) => change.path), ["native.plist"]);
    await assert.rejects(service.switchBranch("--force"));
    // A failing step fails the job with git's message and marks only that task failed.
    const failing = await runJob({ operation: "switch", branch: "missing", clearViteCache: false });
    assert.equal(failing.status, "failed");
    assert.match(failing.error ?? "", /origin\/missing does not exist/);
    assert.deepEqual(failing.report?.steps.map((step) => step.status), ["failed", "skipped"]);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    if (previous === undefined) delete process.env.GETGO_WEB_ROOT;
    else process.env.GETGO_WEB_ROOT = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
