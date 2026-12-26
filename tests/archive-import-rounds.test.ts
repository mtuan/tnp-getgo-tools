import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { archiveTopicId, planArchiveImport } from "../src/features/source-pdf-sync/domain/source-pdf-sync.js";
import { readArchive } from "../src/features/source-pdf-sync/main/archive-papers.js";
import { ensureTopic } from "../src/features/source-pdf-sync/main/archive-v3-import.js";
import { placeInContestArchive } from "../src/features/topics/repository/contest-source-import.js";

const write = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof value === "string" ? value : JSON.stringify(value));
};

async function repository() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "archive-rounds-"));
  const entry = (file: string) => ({ year: 2023, level: "other", site: "codemath-vn-2", url: `https://x/${file}`, file, bytes: 5, contest: "SEAMO" });
  await write(path.join(root, "sources", "sites.json"), []);
  await write(path.join(root, "sources", "codemath-vn", "index.json"), [entry("2023/x-b.pdf"), entry("2023/b.pdf")]);
  await write(path.join(root, "sources", "codemath-vn", "2023", "x-b.pdf"), "%PDF-x");
  await write(path.join(root, "sources", "codemath-vn", "2023", "b.pdf"), "%PDF-n");
  for (const folder of ["seamo", "timo", "itmc"]) await write(path.join(root, "sources", folder, "index.json"), []);
  return root;
}

test("a paper converted for a round goes to that round's topic, not the main round's", async () => {
  const root = await repository();
  try {
    const slot = { level: "seamo-main-paper-b", year: 2023 };
    assert.equal(await placeInContestArchive(root, "SEAMO", "codemath-vn/2023/x-b.pdf", { ...slot, round: "SEAMO X" }), "seamo/2023/x-paper-b-1.pdf");
    assert.equal(await placeInContestArchive(root, "SEAMO", "codemath-vn/2023/b.pdf", { ...slot, round: "" }), "seamo/2023/paper-b-1.pdf");
    const topics = (await readArchive(root)).filter(paper => paper.contest === "seamo").map(paper => {
      const plan = planArchiveImport({ ...paper, sha256: paper.file }, [], new Set());
      return "import" in plan && [paper.file, plan.import.topicId];
    });
    assert.deepEqual(topics, [["sources/seamo/2023/paper-b-1.pdf", "seamo-main-paper-b"], ["sources/seamo/2023/x-paper-b-1.pdf", "seamo-main-x-paper-b"]]);
    // The same paper, placed earlier under the wrong round, is corrected.
    await placeInContestArchive(root, "SEAMO", "codemath-vn/2023/b.pdf", { ...slot, round: "Global Round" });
    assert.equal((await readArchive(root)).find(paper => paper.file.endsWith("/paper-b-1.pdf"))?.level, "x-paper-b");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("another contest's round is kept beside the level; a round not known is refused", async () => {
  const root = await repository();
  try {
    await placeInContestArchive(root, "ITMC", "codemath-vn/2023/b.pdf", { level: "itmc-main-grade-4", year: 2023, round: "Final" });
    const [paper] = (await readArchive(root)).filter(item => item.contest === "itmc");
    assert.deepEqual([paper.level, paper.round, archiveTopicId(paper.contest, paper.level, paper.round)], ["grade-4", "Final", "itmc-main-final-grade-4"]);
    // TIMO's level is named by one round's topic: a paper of another round still goes to its own round's topic.
    await placeInContestArchive(root, "TIMO", "codemath-vn/2023/x-b.pdf", { level: "timo-main-heat-grade-4", year: 2023, round: "Final" });
    const [timo] = (await readArchive(root)).filter(item => item.contest === "timo");
    assert.deepEqual([timo.level, timo.round, archiveTopicId(timo.contest, timo.level, timo.round)], ["grade-4", "Final", "timo-main-final-grade-4"]);
    await assert.rejects(placeInContestArchive(root, "TIMO", "codemath-vn/2023/b.pdf", { level: "timo-main-grade-4", year: 2023, round: "" }), /round .* is not known/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("a round's missing topic is made in its round folder, named like those beside it and unpublished", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "archive-topic-"));
  const seamo = path.join(root, "content-v3", "SEAMO");
  const topic = (round: string, id: string, title: string, extra = {}) => write(path.join(seamo, round, id, "topic.json"), { id, title: { en: title, vi: title }, grades: [1, 2], order: 21, ...extra });
  await topic("National Round", "seamo-main-paper-a", "SEAMO · National Round · PAPER A", { order: 14, publishedHash: "h", marketplace: { state: "listed", listed: true, publishedHash: "m" } });
  await topic("SEAMO X", "seamo-main-x-paper-b", "SEAMO · International Round · PAPER B", { grades: [3, 4], rounds: [{ id: "seamox" }] });
  for (const directory of ["National Round/seamo-main-paper-a", "SEAMO X/seamo-main-x-paper-b"]) await fs.mkdir(path.join(seamo, directory, "quizzes"));
  const topics = new Map([["seamo-main-paper-a", path.join(seamo, "National Round", "seamo-main-paper-a")], ["seamo-main-x-paper-b", path.join(seamo, "SEAMO X", "seamo-main-x-paper-b")]]);
  try {
    const made = await ensureTopic(root, { contest: "seamo", level: "x-paper-a", site: "kangaroo-pakistan", file: "f.pdf", sha256: "a" }, "seamo-main-x-paper-a", topics);
    assert.equal(path.relative(seamo, made), path.join("SEAMO X", "seamo-main-x-paper-a"));
    const saved = JSON.parse(await fs.readFile(path.join(made, "topic.json"), "utf8"));
    assert.equal(saved.title.en, "SEAMO · International Round · PAPER A");
    assert.deepEqual([saved.grades, saved.rounds, saved.publishedHash, saved.marketplace], [[1, 2], [{ id: "seamox" }], undefined, { state: "unlisted", listed: false }]);
    // A main-round topic goes beside the others of the main round.
    const national = await ensureTopic(root, { contest: "seamo", level: "paper-c", site: "kangaroo-pakistan", file: "f.pdf", sha256: "c" }, "seamo-main-paper-c", topics);
    assert.equal(path.relative(seamo, national), path.join("National Round", "seamo-main-paper-c"));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
