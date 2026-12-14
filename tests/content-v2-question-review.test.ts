import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  loadContentV2Question,
  loadContentV2Quiz,
  loadContentV2Topic,
  saveContentV2Question,
  saveContentV2Quiz,
  saveContentV2Topic,
} from "../src/features/topics/repository/content-v2-repository.js";
import { folderManifest } from "../src/features/topics/domain/content-v3-folder-manifest.js";
import { withContentDataset } from "../src/features/topics/repository/content-source.js";
import { reviewAllContentV2Questions } from "../src/features/topics/repository/content-v2-question-review.js";

test("reviews all content-v2 questions and invalidates the quiz once", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v2-review-all-"));
  const topic = await saveContentV2Topic(root, {
    schemaVersion: 2,
    id: "math",
    type: "competition",
    title: "Math",
    subject: "mathematics",
    marketplace: { state: "unlisted" },
  });
  const quiz = await saveContentV2Quiz(root, topic, {
    schemaVersion: 2,
    id: "quiz-one",
    topicId: topic.id,
    type: "competition-paper",
    title: "Quiz one",
    grade: "3",
    round: "main",
    year: "2005",
    marketplace: { state: "unlisted" },
  });
  for (const order of [1, 2])
    await saveContentV2Question(root, topic, quiz, {
      schemaVersion: 2,
      id: `q${order}`,
      type: "competition-question",
      order,
      status: order === 2 ? "reviewed" : "draft",
      text: { en: `Question ${order}` },
      answer: { type: "input", correct: String(order) },
    });

  const result = await reviewAllContentV2Questions(root, topic, quiz);

  assert.deepEqual(result, { reviewed: 2, changed: 1 });
  assert.equal(
    (await loadContentV2Question(root, topic.id, quiz.id, "q1")).status,
    "reviewed",
  );
  assert.equal(
    (await loadContentV2Question(root, topic.id, quiz.id, "q2")).status,
    "reviewed",
  );
});

test("saving a V3 question preserves the quiz manifest envelope", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-question-save-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topicDirectory = path.join(root, "content-v3", "math");
  const quizDirectory = path.join(topicDirectory, "quiz-one");
  await fs.mkdir(quizDirectory, { recursive: true });
  const topic = {
    schemaVersion: 2, id: "math", type: "competition", title: "Math", subject: "mathematics",
  };
  const quiz = {
    schemaVersion: 2, id: "quiz-one", topicId: topic.id, type: "competition-paper",
    title: "Quiz one", grade: "3", round: "main", year: "2005",
  };
  const configuration = { customSetting: true };
  const manifestPath = path.join(quizDirectory, "manifest.json");
  await fs.writeFile(path.join(topicDirectory, "manifest.json"), JSON.stringify(folderManifest("topic", topic)));
  await fs.writeFile(manifestPath, JSON.stringify(folderManifest("quiz", {
    ...quiz, publishedHash: "a".repeat(64), publishedAt: "2026-01-01T00:00:00.000Z",
  }, configuration)));
  await withContentDataset(root, "v3", async () => {
    const savedQuiz = await loadContentV2Quiz(root, topic.id, quiz.id);
    const savedTopic = await loadContentV2Topic(root, topic.id);
    await saveContentV2Question(root, savedTopic, savedQuiz, {
      schemaVersion: 2, id: "q1", type: "competition-question", order: 0,
      status: "draft", text: { en: "What is 1 + 1?" },
      answer: { type: "input", correct: "2" },
    });
  });
  assert.deepEqual(JSON.parse(await fs.readFile(manifestPath, "utf8")), folderManifest("quiz", quiz, configuration));
  const question = await withContentDataset(root, "v3",
    () => loadContentV2Question(root, topic.id, quiz.id, "q1"));
  assert.equal(question.id, "q1");
});
