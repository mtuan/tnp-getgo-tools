import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { contentV3FolderKind } from "../src/features/topics/repository/content-v3-folder-kind.js";

test("content-v3 folders support current, legacy, and structural topics", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-folder-kind-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const current = path.join(root, "current");
  const legacy = path.join(root, "legacy");
  const structural = path.join(root, "structural");
  const quiz = path.join(root, "quiz");
  await Promise.all([current, legacy, structural, quiz].map(directory => fs.mkdir(directory)));
  await fs.writeFile(path.join(current, "manifest.json"), JSON.stringify({
    schemaVersion: 1, type: "topic", fields: { id: "current" }, configuration: {},
  }));
  await fs.writeFile(path.join(legacy, "topic.json"), JSON.stringify({ id: "legacy" }));
  await fs.writeFile(path.join(quiz, "quiz.json"), JSON.stringify({ id: "quiz" }));

  assert.equal(await contentV3FolderKind(current), "topic");
  assert.equal(await contentV3FolderKind(legacy), "topic");
  assert.equal(await contentV3FolderKind(structural), "topic");
  assert.equal(await contentV3FolderKind(quiz), "quiz");
});

test("content-v3 folder kind rejects a missing directory", async () => {
  await assert.rejects(
    contentV3FolderKind(path.join(os.tmpdir(), `missing-v3-folder-${Date.now()}`)),
    /selected folder no longer exists/i,
  );
});
