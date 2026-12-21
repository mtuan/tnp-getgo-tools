import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";
import { matchSourceCandidates, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";
import { gridLevels, gridShape } from "../src/features/topics/domain/contest-grid.js";

const file = (name: string, extra: Partial<SourceCandidateFile> = {}): SourceCandidateFile =>
  ({ siteId: "gmaths", siteName: "gmaths", url: `https://example.org/${name}`, path: `gmaths/undated/${name}`, folder: "gmaths", ...extra });

test("lays out a contest's table: levels youngest first, a level only the sources have, and only the problems when focused", () => {
  const levels = [{ topicId: "itmc-main-grade-4", title: "Grade 4", order: 1 }, { topicId: "itmc-main-grade-2", title: "Grade 2", order: 2 }];
  const quizzes: CoverageQuiz[] = [
    { topicId: "itmc-main-grade-2", quizId: "g2-2020", title: "Grade 2 2020" },
    { topicId: "itmc-main-grade-2", quizId: "g2-2018", title: "Grade 2 2018" },
    { topicId: "itmc-main-grade-4", quizId: "g4-2020", title: "Grade 4 2020" },
    { topicId: "itmc-main-grade-4", quizId: "g4-2019", title: "Grade 4 2019" },
    { topicId: "itmc-main-grade-4", quizId: "g4-2018", title: "Grade 4 2018" },
  ];
  const files = [file("Grade-2_ITMC2019.pdf"), file("Grade-3_ITMC2017.pdf")];
  const base = buildContestCoverage(levels, quizzes, null, sourcePaperSlots("ITMC", levels, files));
  const coverage = { ...base, sources: matchSourceCandidates("ITMC", base, files) };
  assert.deepEqual(gridLevels("ITMC", coverage).map(level => level.key), ["itmc-main-grade-2", "source:grade-3", "itmc-main-grade-4"]);
  assert.deepEqual(gridShape("ITMC", coverage, false).years, [2020, 2019, 2018, 2017]);
  // Focused: Grade 2's missing 2019 paper and Grade 3's 2017 source paper; Grade 4 is complete.
  const focused = gridShape("ITMC", coverage, true);
  assert.deepEqual(focused.levels.map(level => level.key), ["itmc-main-grade-2", "source:grade-3"]);
  assert.deepEqual(focused.years, [2019, 2017]);
});
