import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listContentV3FolderChildren } from "../src/features/topics/repository/content-v3-folder-children.js";

test("content-v3 folder listing returns only immediate topic folders", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-folder-children-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, "IKMC", "ecolier"), { recursive: true });
  await fs.mkdir(path.join(root, "IKMC", "quizzes", "quiz-1"), { recursive: true });
  await fs.writeFile(path.join(root, "IKMC", "ecolier", "topic.json"), JSON.stringify({
    id: "ecolier", title: { en: "Ecolier", vi: "Ecolier" },
  }));

  const rootItems = await listContentV3FolderChildren(root, root);
  assert.deepEqual(rootItems, [{ path: "IKMC", label: "IKMC", hasChildren: true, acceptsQuizzes: false }]);
  const ikmcItems = await listContentV3FolderChildren(root, path.join(root, "IKMC"));
  assert.deepEqual(ikmcItems, [{ path: "IKMC/ecolier", label: "Ecolier", hasChildren: false, acceptsQuizzes: true }]);
});
