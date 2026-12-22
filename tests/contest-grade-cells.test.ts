import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, coverageCellKey, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";
import { coverageByGrade } from "../src/features/topics/domain/contest-grade-cells.js";

const quiz = (topicId: string, quizId: string, title: string, extra: Partial<CoverageQuiz> = {}): CoverageQuiz => ({ topicId, quizId, title, ...extra });

test("merges a grade's regions into one cell: a region without its paper is not missing", () => {
  const levels = [{ topicId: "ikmc-main-ecolier", title: "Ecolier", order: 1 }, { topicId: "ikmc-main-cadet", title: "Cadet", order: 2 }];
  const coverage = coverageByGrade(buildContestCoverage(levels, [
    quiz("ikmc-main-ecolier", "e-2021", "Ecolier 2021"),
    quiz("ikmc-main-ecolier", "e-2021-euro", "Ecolier 2021 Euro", { storedRegion: "Euro" }),
    quiz("ikmc-main-ecolier", "e-2022", "Ecolier 2022"),
    quiz("ikmc-main-cadet", "c-2021-euro", "Cadet 2021 Euro", { storedRegion: "Euro" }),
  ], null));
  const cell = (level: string, year: number) => coverage.cells.find(item => coverageCellKey(item.level, item.year, item.region, item.round) === coverageCellKey(level, year, "", ""))!;
  assert.deepEqual(coverage.regions, [""]);
  // Ecolier 2021: Inter and Euro, both converted; 2022 has Inter only, so Euro is not missing.
  assert.deepEqual([cell("ikmc-main-ecolier", 2021).status, cell("ikmc-main-ecolier", 2021).quizzes.length], ["have", 2]);
  assert.equal(cell("ikmc-main-ecolier", 2022).status, "have");
  // Cadet 2021 has Euro only; Cadet 2022 has nothing at all, so it is missing.
  assert.equal(cell("ikmc-main-cadet", 2021).status, "have");
  assert.equal(cell("ikmc-main-cadet", 2022).status, "missing");
  assert.deepEqual(coverage.totals, { have: 3, missing: 1, duplicate: 0, expected: 4 });
});
