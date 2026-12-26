import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, coverageCellKey, quizSlot, setSlotNotHeld, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";

const levels = [
  { topicId: "ikmc-main-ecolier", title: "Ecolier", order: 1 },
  { topicId: "ikmc-main-cadet", title: "Cadet", order: 2 },
];
const quiz = (topicId: string, quizId: string, title: string, extra: Partial<CoverageQuiz> = {}): CoverageQuiz => ({ topicId, quizId, title, ...extra });
const cell = (coverage: ReturnType<typeof buildContestCoverage>, level: string, year: number, region: string) =>
  coverage.cells.find(item => coverageCellKey(item.level, item.year, item.region) === coverageCellKey(level, year, region))!;

test("places quizzes by level, year and region and finds gaps and duplicates", () => {
  const coverage = buildContestCoverage(levels, [
    quiz("ikmc-main-ecolier", "ikmc-ecolier-1", "Ecolier (codemath-vn/2025/ecolier.pdf)", { storedYear: "2020" }),
    quiz("ikmc-main-ecolier", "ikmc-ecolier-2022", "Ecolier 2022"),
    quiz("ikmc-main-ecolier", "ikmc-ecolier-2022-17000", "Ecolier 2022"),
    quiz("ikmc-main-ecolier", "ikmc-ecolier-2022-mock", "Ecolier 2022 - Mock 04"),
    quiz("ikmc-main-ecolier", "ikmc-ecolier-2021-euro", "Ecolier 2021 Euro", { storedRegion: "Euro" }),
    quiz("ikmc-main-cadet", "ikmc-cadet-2021", "Cadet 2021"),
    quiz("ikmc-main-cadet", "ikmc-cadet-x", "Cadet extra"),
  ], null);
  assert.deepEqual(coverage.regions, ["Inter", "Euro"]);
  assert.deepEqual(coverage.years, [2020, 2021, 2022]);
  // The stored year wins over one in the title, which can be the folder its PDF was found in; the title is read without one.
  assert.equal(cell(coverage, "ikmc-main-ecolier", 2020, "Inter").status, "have");
  assert.equal(cell(coverage, "ikmc-main-ecolier", 2021, "Inter").status, "missing");
  const duplicate = cell(coverage, "ikmc-main-ecolier", 2022, "Inter");
  assert.equal(duplicate.status, "duplicate");
  assert.equal(duplicate.quizzes.length, 2);
  assert.equal(duplicate.extras.length, 1);
  // Cadet starts in 2021, so 2020 is not expected; 2022 is.
  assert.equal(cell(coverage, "ikmc-main-cadet", 2020, "Inter").status, "not-expected");
  assert.equal(cell(coverage, "ikmc-main-cadet", 2022, "Inter").status, "missing");
  // Euro runs 2021–2021: Cadet has no Euro quiz, so it is expected from the contest's first Euro year.
  assert.equal(cell(coverage, "ikmc-main-cadet", 2021, "Euro").status, "missing");
  assert.deepEqual(coverage.unplaced.map(item => item.quizId), ["ikmc-cadet-x"]);
  assert.deepEqual(coverage.totals, { have: 3, missing: 3, duplicate: 1, expected: 7 });
});

test("a quiz's stored year comes first, its title's or ID's only without one", () => {
  const title = "TIMO1_QT_22_23.pdf (codemath-vn/2025/other-TIMO1_QT_22_23.pdf)";
  assert.equal(quizSlot(quiz("timo-main-final-grade-1", "timo-final-grade-1", title, { storedYear: "2022" })).year, 2022);
  assert.equal(quizSlot(quiz("timo-main-final-grade-1", "timo-final-grade-1", title)).year, 2025);
  assert.equal(quizSlot(quiz("ikmc-main-cadet", "ikmc-cadet-2021", "Cadet", { storedYear: "" })).year, 2021);
  assert.equal(quizSlot(quiz("ikmc-main-cadet", "ikmc-cadet-x", "Cadet")).year, undefined);
});

test("coverage.json sets the years, removes regions and marks years not held", () => {
  const coverage = buildContestCoverage(levels, [
    quiz("ikmc-main-ecolier", "ikmc-ecolier-2020", "Ecolier 2020"),
    quiz("ikmc-main-cadet", "ikmc-cadet-2020", "Cadet 2020"),
  ], { from: 2019, to: 2022, notHeld: [{ year: 2021 }], levels: { "ikmc-main-cadet": { to: 2020 } } });
  assert.deepEqual(coverage.regions, [""]);
  assert.deepEqual(coverage.years, [2019, 2020, 2021, 2022]);
  assert.equal(cell(coverage, "ikmc-main-ecolier", 2019, "").status, "missing");
  assert.equal(cell(coverage, "ikmc-main-ecolier", 2021, "").status, "not-held");
  assert.equal(cell(coverage, "ikmc-main-cadet", 2022, "").status, "not-expected");
  assert.equal(coverage.config.from, 2019);
});

test("marks one slot not held and back", () => {
  const marked = setSlotNotHeld({ notHeld: [{ year: 2021 }] }, { level: "ikmc-main-cadet", year: 2020, region: "Euro" }, true);
  assert.deepEqual(marked.notHeld, [{ year: 2020, level: "ikmc-main-cadet", region: "Euro" }, { year: 2021 }]);
  assert.deepEqual(setSlotNotHeld(marked, { level: "ikmc-main-cadet", year: 2020, region: "Euro" }, false).notHeld, [{ year: 2021 }]);
});
