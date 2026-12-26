import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { sourceFileFacts } from "../src/features/topics/domain/contest-source-candidates.js";
import { keepQuizCountsIn, quizCounts, saveQuizCounts } from "../src/features/topics/repository/contest-quiz-counts.js";

test("counts a quiz again only when one of its question files changed", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quiz-counts-"));
  const quiz = path.join(root, "quiz");
  const file = (name: string) => path.join(quiz, "questions", name);
  const write = (name: string, status: string) => fs.writeFile(file(name), JSON.stringify({ type: "competition-question", status }));
  const saved = path.join(root, "counts.json");
  try {
    await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
    keepQuizCountsIn(saved);
    await write("q01.json", "reviewed");
    await write("q02.json", "draft");
    assert.deepEqual(await quizCounts(quiz), { count: 2, review: { reviewed: 1, total: 2 } });
    // Written in place, as a script or an AI job may: the folder's own time does not move.
    await write("q02.json", "reviewed");
    assert.deepEqual(await quizCounts(quiz), { count: 2, review: { reviewed: 2, total: 2 } });
    await fs.rm(file("q01.json"));
    assert.deepEqual(await quizCounts(quiz), { count: 1, review: { reviewed: 1, total: 1 } });
    await saveQuizCounts();
    const kept = JSON.parse(await fs.readFile(saved, "utf8")) as { quizzes: Record<string, { count: number }> };
    assert.equal(kept.quizzes[quiz].count, 1);
    // Unchanged files: the remembered counts are used.
    assert.deepEqual(await quizCounts(quiz), { count: 1, review: { reviewed: 1, total: 1 } });
    // A damaged question is left out, and counted once it is repaired.
    await fs.writeFile(file("q03.json"), "{");
    assert.equal((await quizCounts(quiz)).count, 1);
    await write("q03.json", "draft");
    assert.equal((await quizCounts(quiz)).count, 2);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("reads a source file's facts again when it is edited, and never hands out the remembered ones", () => {
  const file = { siteId: "itmc", siteName: "ITMC", folder: "itmc", url: "https://example.test/Grade-4_ITMC2019.pdf" };
  const first = sourceFileFacts(file);
  assert.deepEqual([first.contest, first.year, first.level], ["ITMC", 2019, "grade-4"]);
  first.year = 1999;
  assert.equal(sourceFileFacts({ ...file }).year, 2019);
  assert.equal(sourceFileFacts({ ...file, manual: { year: 2021 } }).year, 2021);
});
