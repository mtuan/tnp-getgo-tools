import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { coverageCellKey } from "../src/features/topics/domain/contest-coverage.js";
import { matchSourceCandidates, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";
import { roundTitle } from "../src/features/topics/domain/contest-grid.js";
import { loadContestCoverage, roundOfFolder } from "../src/features/topics/repository/contest-coverage-repository.js";

const write = async (file: string, value: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value));
};

test("names the round a round folder holds", () => {
  assert.equal(roundOfFolder("National Round"), "");
  assert.equal(roundOfFolder("Round 1"), "");
  assert.equal(roundOfFolder("Final"), "Final");
  assert.equal(roundOfFolder("SEAMO X"), "SEAMO X");
});

test("merges a contest's round folders into its levels, each quiz in its round", async () => {
  const repository = await fs.mkdtemp(path.join(os.tmpdir(), "coverage-rounds-"));
  const seamo = path.join(repository, "content-v3", "SEAMO");
  const topic = (round: string, id: string, title: string) => write(path.join(seamo, round, id, "topic.json"), { id, title: { en: title }, order: id.length });
  await topic("National Round", "seamo-main-paper-a", "SEAMO · National Round · PAPER A");
  await topic("SEAMO X", "seamo-main-x-paper-a", "SEAMO · International Round · PAPER A");
  await write(path.join(seamo, "National Round", "seamo-main-paper-a", "quizzes", "a-2023", "quiz.json"), { id: "a-2023", title: "Paper A 2023", year: 2023 });
  await write(path.join(seamo, "SEAMO X", "seamo-main-x-paper-a", "quizzes", "xa-2023", "quiz.json"), { id: "xa-2023", title: "X Paper A 2023", year: 2023 });
  await write(path.join(seamo, "National Round", "seamo-main-paper-a", "quizzes", "a-2023-final", "quiz.json"), { id: "a-2023-final", title: "Paper A 2023 Final", year: 2023 });
  await topic("National Round", "seamo-main-paper-d", "SEAMO · National Round · PAPER D");
  await write(path.join(seamo, "National Round", "seamo-main-paper-d", "quizzes", "d-2023", "quiz.json"), { id: "d-2023", title: "Paper D 2023", year: 2023 });
  await write(path.join(seamo, "SEAMO X", "manifest.json"), { fields: { id: "seamo-x", title: { en: "International Round", vi: "Vòng Quốc tế" } } });
  try {
    const coverage = await loadContestCoverage(repository, "SEAMO");
    // The round folder's manifest names the round for display; the main round has the contest's standard name.
    assert.deepEqual(coverage.roundTitles, { "": { en: "National Round", vi: "Vòng quốc gia" }, "SEAMO X": { en: "International Round", vi: "Vòng Quốc tế" } });
    assert.equal(roundTitle(coverage, "SEAMO X", "vi", "Chính"), "Vòng Quốc tế");
    assert.equal(roundTitle(coverage, "", "en", "Main"), "National Round");
    assert.equal(roundTitle(coverage, "Final", "en", "Main"), "Final");
    assert.deepEqual(coverage.levels.map(level => level.topicId).sort(), ["seamo-main-paper-a", "seamo-main-paper-d"]);
    assert.deepEqual(coverage.rounds, ["", "SEAMO X", "Final"]);
    const held = (round: string) => coverage.cells.find(cell => cell.level === "seamo-main-paper-a" && cell.year === 2023 && cell.round === round)?.quizzes.map(quiz => quiz.quizId);
    assert.deepEqual(held(""), ["a-2023"]);
    assert.deepEqual(held("SEAMO X"), ["xa-2023"]);
    // The main-round folder keeps a quiz's own round from its title.
    assert.deepEqual(held("Final"), ["a-2023-final"]);
    // Paper D has no SEAMO X topic, so no SEAMO X paper is expected for it.
    assert.equal(coverage.cells.find(cell => cell.level === "seamo-main-paper-d" && cell.year === 2023 && cell.round === "SEAMO X")?.status, "not-expected");
  } finally {
    await fs.rm(repository, { recursive: true, force: true });
  }
});

test("matches SEAMO X papers to the SEAMO X round once it has its own folder", () => {
  const levels = [{ topicId: "seamo-main-paper-b", title: "PAPER B", order: 1 }];
  const file: SourceCandidateFile = { siteId: "seamo", siteName: "seamo", url: "https://example.org/x.pdf", path: "seamo/2022/Seamo_X_2022_Paper_B.pdf", folder: "seamo" };
  assert.deepEqual(sourcePaperSlots("SEAMO", levels, [file]), [{ level: "seamo-main-paper-b", year: 2022, round: "SEAMO X" }]);
  const cell = { level: "seamo-main-paper-b", year: 2022, region: "", round: "SEAMO X", status: "missing" as const, quizzes: [] };
  const found = matchSourceCandidates("SEAMO", { levels, cells: [cell] as never }, [file]);
  assert.equal(found.cells[coverageCellKey("seamo-main-paper-b", 2022, "", "SEAMO X")]?.[0]?.match, "exact");
});
