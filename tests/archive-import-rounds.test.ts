import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { archiveTopicId, planArchiveImport } from "../src/features/source-pdf-sync/domain/source-pdf-sync.js";
import { readArchive } from "../src/features/source-pdf-sync/main/archive-papers.js";
import { titleGrade } from "../src/features/source-pdf-sync/domain/archive-quiz-name.js";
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

test("a paper's title gives one grade or a range of grades", () => {
  assert.equal(titleGrade("Tong-hop-de-thi-AMC-khoi-3-4.pdf"), "3–4");
  assert.equal(titleGrade("amc_lop_5-_6_2017-UP.pdf"), "5–6");
  assert.equal(titleGrade("Tong-hop-de-thi-ITMC-khoi-2-1.pdf"), "2");
  assert.equal(titleGrade("Đề thi TIMO lớp 5"), "5");
  assert.equal(titleGrade("PAPER C 2018"), "");
});

test("an imported paper is named by grade, year, round and country, not by its file", () => {
  const existing: Array<{ topicId: string; quizId: string; title: string }> = [];
  const taken = new Set<string>();
  const name = (contest: string, level: string | undefined, year: number | undefined, label: string, round?: string) => {
    const plan = planArchiveImport({ contest, level, year, label, round, generic: true, site: "kangaroo-pakistan", file: `sources/${contest}/${label}`, sha256: `${existing.length}` }, existing, taken);
    assert.ok("import" in plan);
    existing.push(plan.import);
    return plan.import.title + (plan.import.fromFile ? " [file]" : "");
  };
  assert.equal(name("amc", "grade-3", 2004, "Tong-hop-de-thi-AMC-khoi-3-4.pdf"), "Grade 3–4 2004 Main Round Australia");
  assert.equal(name("timo", "grade-4", 2020, "a.pdf", "Heat"), "Grade 4 2020 Heat Round");
  assert.equal(name("timo", "grade-4", 2020, "b.pdf", "Heat"), "Grade 4 2020 Heat Round Paper 2");
  assert.equal(name("asmo", "grade-2", undefined, "ASMO_2.pdf"), "Grade 2");
  assert.equal(name("itmc", "grade-3", 2018, "ITMC 3 Pre-NE.pdf"), "Grade 3 2018 Pre-NE");
  // Contests with a consistent pattern of their own keep it.
  assert.equal(name("seamo", "paper-c", 2021, "Tong-hop-de-thi-Seamo-C.pdf"), "PAPER C 2021");
  assert.equal(name("seamo", "x-paper-c", 2021, "x.pdf"), "PAPER C 2021 X");
  assert.equal(name("ikmc", "benjamin", 2024, "x.pdf"), "Benjamin 2024");
  // A mixed collection: the file name says the contest and grade, or nothing useful.
  assert.equal(name("codemath-vn", undefined, 2015, "SASMO_lop_4_2015.pdf"), "Grade 4 2015 SASMO");
  assert.equal(name("codemath-vn", undefined, undefined, "aimo-so-tay-lop-2.pdf").endsWith("[file]"), true);
});
