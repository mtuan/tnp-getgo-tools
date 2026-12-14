import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { folderManifest } from "../src/features/topics/domain/content-v3-folder-manifest.js";
import { loadContentV2Question } from "../src/features/topics/repository/content-v2-repository.js";
import { withContentDataset } from "../src/features/topics/repository/content-source.js";
import { saveQuizNormalization } from "../src/features/topics/repository/content-v3-quiz-normalization.js";

test("confirmed normalization saves changed questions as unreviewed and keeps a byte-exact backup", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-quiz-normalization-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topic = { schemaVersion: 2, id: "math", type: "competition", title: "Math", subject: "mathematics" };
  const quiz = { schemaVersion: 2, id: "quiz-one", topicId: topic.id, type: "competition-paper",
    title: "Quiz one", grade: "3", round: "main", year: "2005" };
  const topicDirectory = path.join(root, "content-v3", topic.id);
  const quizDirectory = path.join(topicDirectory, quiz.id);
  const questionDirectory = path.join(quizDirectory, "questions");
  await fs.mkdir(questionDirectory, { recursive: true });
  await fs.writeFile(path.join(topicDirectory, "manifest.json"), JSON.stringify(folderManifest("topic", topic)));
  const manifest = JSON.stringify(folderManifest("quiz", { ...quiz, publishedHash: "a".repeat(64) }));
  await fs.writeFile(path.join(quizDirectory, "manifest.json"), manifest);
  const writeQuestion = async (id: string, order: number) => {
    const bytes = JSON.stringify({ schemaVersion: 2, id, order, type: "competition-question",
      status: "reviewed", reviewStages: { static: true, dynamic: true },
      text: { en: "Count.\n\nHow many?" }, answer: { type: "input", correct: "3" } }, null, 4);
    await fs.writeFile(path.join(questionDirectory, id + ".json"), bytes);
    return bytes;
  };
  const original = await writeQuestion("q1", 0);
  const untouched = await writeQuestion("q2", 1);
  await withContentDataset(root, "v3", async () => {
    const before = await loadContentV2Question(root, topic.id, quiz.id, "q1");
    assert.equal(before.type, "competition-question");
    if (before.type !== "competition-question") return;
    const after = { ...before, text: { en: "Count.\nHow many?" }, status: "pending" as const,
      reviewStages: { static: false, dynamic: false } };
    const apply = () => saveQuizNormalization(root, topic.id, quiz.id, [{ before, after }], path.join(root, "backups"));
    const result = await apply();
    assert.equal(result.saved[0]?.status, "pending");
    assert.deepEqual(await loadContentV2Question(root, topic.id, quiz.id, "q1"), JSON.parse(JSON.stringify(result.saved[0])));
    assert.equal(await fs.readFile(path.join(questionDirectory, "q2.json"), "utf8"), untouched);
    assert.equal(await fs.readFile(path.join(result.backupPath, "questions/q1.json"), "utf8"), original);
    assert.equal(await fs.readFile(path.join(result.backupPath, "manifest.json"), "utf8"), manifest);
    await assert.rejects(apply, /changed before normalization/u);
  });
});
