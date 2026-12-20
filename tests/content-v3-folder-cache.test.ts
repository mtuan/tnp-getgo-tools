import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cachedContentV3Folders } from "../src/features/topics/repository/content-v3-folder-discovery.js";

const manifest = (type: "topic" | "quiz", id: string, title = id) =>
  JSON.stringify({ schemaVersion: 1, type, fields: { id, title }, configuration: {} });

test("the content-v3 folder index is reused until a folder or manifest changes", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-folder-cache-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topic = path.join(root, "contest");
  const quiz = path.join(topic, "quiz-a");
  await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
  await fs.writeFile(path.join(topic, "manifest.json"), manifest("topic", "contest"));
  await fs.writeFile(path.join(quiz, "manifest.json"), manifest("quiz", "quiz-a"));

  const first = await cachedContentV3Folders(root);
  assert.ok(first.quizzes.has("contest/quiz-a"));

  // A question or publish-state save leaves every listed folder alone.
  await fs.writeFile(path.join(quiz, "questions", "q1.json"), "{}");
  await fs.writeFile(path.join(quiz, "publish-state.json"), "{}");
  assert.equal(await cachedContentV3Folders(root), first);

  // A new quiz folder changes its topic folder.
  const added = path.join(topic, "quiz-b");
  await fs.mkdir(added);
  await fs.writeFile(path.join(added, "manifest.json"), manifest("quiz", "quiz-b"));
  const second = await cachedContentV3Folders(root);
  assert.notEqual(second, first);
  assert.ok(second.quizzes.has("contest/quiz-b"));

  // A rewritten manifest is read again.
  await fs.writeFile(path.join(quiz, "manifest.json"), manifest("quiz", "quiz-a", "Renamed quiz"));
  const third = await cachedContentV3Folders(root);
  assert.equal(third.quizzes.get("contest/quiz-a")?.fields.title, "Renamed quiz");

  // A removed quiz folder drops out.
  await fs.rm(added, { recursive: true });
  assert.ok(!(await cachedContentV3Folders(root)).quizzes.has("contest/quiz-b"));
});
