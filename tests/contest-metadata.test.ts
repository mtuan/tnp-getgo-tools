import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage } from "../src/features/topics/domain/contest-coverage.js";
import { hasMainRound, readRound } from "../src/features/topics/domain/contest-rounds.js";
import { contestTopicMetadata, levelMetadata, roundMetadata } from "../src/features/topics/domain/contest-metadata.js";
import { v3FolderRows } from "../src/features/topics/domain/v3-folder-rows.js";

test("a contest topic is named in both languages from its own contest, round and level", () => {
  const timo = contestTopicMetadata("TIMO", "Heat", "grade-4");
  assert.deepEqual(timo.title, { en: "TIMO · National Round · Grade 4", vi: "TIMO · Vòng quốc gia · Lớp 4" });
  assert.deepEqual(timo.rounds, [{ id: "hr", title: { en: "National Round", vi: "Vòng quốc gia" } }]);
  assert.equal(timo.description.en, "Thailand International Mathematical Olympiad");
  // A contest with one unnamed round leaves it out of the title.
  assert.deepEqual(contestTopicMetadata("AMC", "", "grade-3-4").title, { en: "AMC Grades 3-4", vi: "AMC Lớp 3-4" });
});

test("rounds of one contest keep different IDs, and an unknown contest is not given another's name", () => {
  assert.equal(new Set(["Pre-NE", "Heat", "Final"].map(round => roundMetadata("HKIMO", round).id)).size, 3);
  assert.deepEqual(contestTopicMetadata("NEWONE", "", "grade-2").description, { en: "", vi: "" });
});

test("levels carry the school grades they are for", () => {
  assert.deepEqual(levelMetadata("paper-b").grades, [3, 4]);
  assert.deepEqual(levelMetadata("cadet").grades, [7, 8]);
});

test("a folder's topics are listed in the language asked for", () => {
  const snapshot = { contentV2: { quizzes: [], topics: [
    { id: "x", title: { en: "Grade 4", vi: "Lớp 4" }, description: "", filePath: "/repo/content-v3/TIMO/x/topic.json" },
  ] }, quizzes: [] } as any;
  assert.deepEqual([v3FolderRows(snapshot, "TIMO", "vi")[0].title, v3FolderRows(snapshot, "TIMO", "en")[0].title], ["Lớp 4", "Grade 4"]);
});

test("a contest whose rounds are all named expects no papers in an unnamed round", () => {
  const levels = [{ topicId: "timo-main-heat-grade-4", title: "Grade 4", order: 1, rounds: ["Heat"] }];
  const quizzes = [{ topicId: levels[0].topicId, quizId: "timo-2024", title: "TIMO 2024", storedRound: "Heat", questionCount: 1 }] as any;
  const timo = buildContestCoverage(levels, quizzes, { rounds: ["", "Heat"] }, [], hasMainRound("TIMO"));
  assert.deepEqual([timo.rounds, timo.totals.missing], [["Heat"], 0]);
  // SEAMO's unnamed round is its national one: still expected.
  assert.deepEqual(buildContestCoverage(levels, quizzes, null, [], hasMainRound("SEAMO")).rounds, ["", "Heat"]);
  assert.equal(readRound("BIG BAY BEI", "QUALIFIER ROUND 2021-2022"), "Pre-NE");
});
