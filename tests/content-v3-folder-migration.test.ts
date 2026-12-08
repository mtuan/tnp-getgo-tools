import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { migrateContentV3FolderStructure, planContentV3FolderMigration } from "../src/features/topics/main/content-v3-folder-migration.js";
import { discoverContentV3Folders } from "../src/features/topics/repository/content-v3-folder-discovery.js";

const writeJson = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
};

test("migrates legacy V3 topics, quizzes, and source bundles without losing files", async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-folders-"));
  const repository = path.join(temporary, "repository");
  const backups = path.join(temporary, "backups");
  const family = path.join(repository, "content-v3", "ikmc");
  const topic = path.join(family, "ikmc-main-ecolier");
  const quiz = path.join(topic, "quizzes", "ikmc-ecolier-2007");
  const bundle = path.join(family, "source-bundles", "2007-en");
  await writeJson(path.join(topic, "topic.json"), { id: "ikmc-main-ecolier", type: "competition", title: { en: "Ecolier" } });
  await writeJson(path.join(quiz, "quiz.json"), { id: "ikmc-ecolier-2007", topicId: "ikmc-main-ecolier", type: "competition", title: { en: "2007" } });
  await writeJson(path.join(quiz, "source-bundle.json"), { canonicalSource: "content-v3/ikmc/source-bundles/2007-en/source.pdf" });
  await fs.mkdir(path.join(quiz, "assets"), { recursive: true });
  await fs.writeFile(path.join(quiz, "assets", "marker.bin"), Buffer.from([0, 1, 2, 255]));
  await writeJson(path.join(bundle, "source-extract", "document.json"), { source: { sha256: "abc" }, pages: [] });
  await fs.writeFile(path.join(bundle, "source.pdf"), "pdf bytes");

  const plan = await planContentV3FolderMigration(repository);
  assert.deepEqual({ required: plan.required, topics: plan.topicCount, quizzes: plan.quizCount, bundles: plan.bundleCount },
    { required: true, topics: 1, quizzes: 1, bundles: 1 });
  const result = await migrateContentV3FolderStructure(repository, backups);
  assert.ok(result.backupPath.startsWith(backups));

  const migratedRoot = path.join(repository, "content-v3");
  const index = await discoverContentV3Folders(migratedRoot);
  assert.equal(index.topics.get("ikmc-main-ecolier")?.parentTopicId, "ikmc");
  assert.equal(index.quizzes.get("ikmc-main-ecolier/ikmc-ecolier-2007")?.parentTopicId, "ikmc-main-ecolier");
  assert.equal(index.topics.get("ikmc-2007-en")?.parentTopicId, "ikmc");
  assert.deepEqual([...await fs.readFile(path.join(topic, "ikmc-ecolier-2007", "assets", "marker.bin"))], [0, 1, 2, 255]);
  const reference = JSON.parse(await fs.readFile(path.join(topic, "ikmc-ecolier-2007", "source-bundle.json"), "utf8"));
  assert.equal(reference.canonicalSource, "content-v3/ikmc/2007-en/source.pdf");
  await fs.access(path.join(result.backupPath, "ikmc", "ikmc-main-ecolier", "quizzes", "ikmc-ecolier-2007", "quiz.json"));
  await fs.access(path.join(migratedRoot, "ikmc", "2007-en", "source.pdf"));
  assert.equal((await planContentV3FolderMigration(repository)).required, false);

  await fs.rm(temporary, { recursive: true, force: true });
});
