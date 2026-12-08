import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { moveContentV3Quiz } from "../src/features/topics/repository/content-v3-quiz-move.js";

const topic = (id: string) => ({
  schemaVersion: 2, id, type: "competition", title: id, description: "", subjects: [], grades: [],
  supportedLanguages: ["en", "vi"], status: "draft", order: 0, subject: "mathematics", rounds: [], gradeGroups: [],
});

test("moving a V3 quiz changes only its quiz folder and ownership", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-quiz-move-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, "source");
  const destination = path.join(root, "destination");
  const quizDirectory = path.join(source, "quizzes", "quiz-2007");
  await fs.mkdir(quizDirectory, { recursive: true });
  await fs.mkdir(destination);
  await fs.writeFile(path.join(source, "topic.json"), JSON.stringify(topic("source")));
  await fs.writeFile(path.join(destination, "manifest.json"), JSON.stringify({
    schemaVersion: 1, type: "topic", fields: topic("destination"), configuration: {},
  }));
  await fs.writeFile(path.join(quizDirectory, "quiz.json"), JSON.stringify({
    schemaVersion: 2, id: "quiz-2007", topicId: "source", type: "competition-paper",
    supportedLanguages: ["en", "vi"], grade: "5", round: "main", year: "2007",
    title: "2007", description: "", status: "draft", order: 0,
  }));

  assert.equal(await moveContentV3Quiz(root, "source", "quiz-2007", "destination"), "destination");
  await fs.access(path.join(source, "topic.json"));
  await assert.rejects(fs.access(quizDirectory));
  const moved = JSON.parse(await fs.readFile(path.join(destination, "quiz-2007", "quiz.json"), "utf8"));
  assert.equal(moved.topicId, "destination");
});
