import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ensurePdfSourceBundleTopic } from "../src/features/topics/main/pdf-source-bundle";

test("creates a missing bundle topic as an unpublished draft", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-bundle-"));
  const quizDirectory = path.join(root, "content-v3", "IKMC", "ikmc-main-benjamin", "quizzes", "quiz-2007-en");
  const topicDirectory = path.resolve(quizDirectory, "../..");
  await fs.mkdir(path.join(quizDirectory, "source-extract"), { recursive: true });
  await fs.writeFile(path.join(topicDirectory, "topic.json"), JSON.stringify({
    schemaVersion: 2, id: "ikmc-main-benjamin", status: "pending", order: 1,
    publishedHash: "published", publishedAt: "published", marketplace: {
      state: "listed", listed: true, featured: false, preview: true,
      publishedHash: "published", publishedAt: "published",
    },
  }));
  await fs.writeFile(path.join(quizDirectory, "quiz.json"), "{}");
  await fs.writeFile(path.join(quizDirectory, "source-extract", "document.json"), JSON.stringify({
    pages: [{ number: 13, text: "C1. First\nC2. Second" }],
  }));

  const result = await ensurePdfSourceBundleTopic(root, path.join(quizDirectory, "quiz.json"), "cadet");
  const created = JSON.parse(await fs.readFile(path.join(root, "content-v3", "IKMC", "ikmc-main-cadet", "topic.json"), "utf8"));
  assert.equal(result.topicId, "ikmc-main-cadet");
  assert.equal(created.status, "draft");
  assert.deepEqual(created.grades, [7, 8]);
  assert.equal(created.marketplace.state, "unlisted");
  assert.equal(created.marketplace.listed, false);
  assert.equal(created.publishedHash, undefined);
  assert.equal(created.marketplace.publishedHash, undefined);
});
