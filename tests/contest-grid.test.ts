import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";
import { matchSourceCandidates, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";
import { gridLevels, gridShape, roundTotals } from "../src/features/topics/domain/contest-grid.js";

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
  assert.deepEqual(focused.columns.map(column => column.key), ["itmc-main-grade-2||", "source:grade-3"]);
  assert.deepEqual(focused.years, [2019, 2017]);
  assert.deepEqual(roundTotals(coverage), [{ round: "", have: 5, expected: 6, duplicate: 0 }]);
});

test("groups the columns by round, then level, each round only for the levels that have it", () => {
  const levels = [{ topicId: "seamo-main-paper-a", title: "Paper A", order: 1, rounds: [""] }, { topicId: "seamo-main-paper-b", title: "Paper B", order: 2, rounds: ["", "SEAMO X"] },
    { topicId: "seamo-main-paper-c", title: "Paper C", order: 3, rounds: ["", "SEAMO X"] }];
  const quizzes: CoverageQuiz[] = [
    { topicId: "seamo-main-paper-a", quizId: "a-2020", title: "Paper A 2020" },
    { topicId: "seamo-main-paper-b", quizId: "b-2020", title: "Paper B 2020" },
    { topicId: "seamo-main-paper-b", quizId: "xb-2020", title: "X Paper B 2020", storedRound: "SEAMO X" },
    { topicId: "seamo-main-paper-c", quizId: "c-2020", title: "Paper C 2020" },
    { topicId: "seamo-main-paper-c", quizId: "xc-2020", title: "X Paper C 2020", storedRound: "SEAMO X" },
  ];
  const coverage = buildContestCoverage(levels, quizzes, null);
  assert.deepEqual(gridShape("SEAMO", coverage, false).columns.map(column => [column.level.slug, column.round]),
    [["paper-a", ""], ["paper-b", ""], ["paper-c", ""], ["paper-b", "SEAMO X"], ["paper-c", "SEAMO X"]]);
  assert.deepEqual(roundTotals(coverage).map(total => [total.round, total.have, total.expected]), [["", 3, 3], ["SEAMO X", 2, 2]]);
});
