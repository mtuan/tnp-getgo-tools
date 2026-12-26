import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, coverageCellKey, type CoverageQuiz } from "../src/features/topics/domain/contest-coverage.js";
import { examFiles, levelSlug, matchSourceCandidates, onSitePage, sourceFileFacts, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";

const file = (folder: string, name: string, extra: Partial<SourceCandidateFile> = {}): SourceCandidateFile =>
  ({ siteId: folder, siteName: folder, url: `https://example.org/${name}`, path: `${folder}/undated/${name}`, folder, ...extra });

test("reads contest, year, level, region and kind from a source file", () => {
  assert.deepEqual(sourceFileFacts(file("gmaths-edu-vn", "other-gmaths-edu-vn-Grade-4_ITMC2019.pdf")), { contest: "ITMC", year: 2019, level: "grade-4", kind: "paper" });
  assert.equal(sourceFileFacts(file("monsu-vn", "Answer-for-Grade-4-ITMC2019.pdf")).kind, "answers");
  assert.equal(sourceFileFacts(file("gmaths-edu-vn", "KET_QUA_HDT1_Vong1_ITMC2020.pdf")).kind, "other");
  assert.equal(sourceFileFacts(file("mathx-vn", "mathx-10-de-thi-thu-itmc-lop4.pdf")).kind, "practice");
  assert.deepEqual(sourceFileFacts(file("codemath-vn", "Tong_hop_de_thi_ITMC_khoi_4.pdf")), { contest: "ITMC", level: "grade-4", kind: "compilation" });
  assert.equal(sourceFileFacts(file("seamo", "Seamo_X_2023_Paper_B.pdf")).level, "x-paper-b");
  assert.deepEqual(sourceFileFacts(file("ikmc", "benjamin-matematica.pdf", { siteId: "matematica-pt", year: 2010, level: "benjamin" })),
    { contest: "IKMC", year: 2010, level: "benjamin", region: "Euro", kind: "paper" });
  assert.equal(levelSlug("seamo-main-x-paper-a", "SEAMO"), "x-paper-a");
});

test("a level's slug leaves out the contest's round its topic ID names", () => {
  assert.equal(levelSlug("timo-main-heat-grade-1", "TIMO"), "grade-1");
  assert.equal(levelSlug("timo-main-pre-ne-grade-6", "TIMO"), "grade-6");
  assert.equal(levelSlug("itmc-main-final-grade-4", "ITMC"), "grade-4");
  assert.equal(levelSlug("itmc-main-grade-4", "ITMC"), "grade-4");
  assert.equal(levelSlug("ikmc-main-pre-ecolier", "IKMC"), "pre-ecolier");
});

test("a round topic's level takes the source papers of its grade in every round", () => {
  const levels = [{ topicId: "timo-main-heat-grade-1", title: "Grade 1", order: 1, rounds: ["Heat", "Final"] }];
  const paper = file("timo", "timo-final-1.pdf", { path: "timo/2022/grade-1-1.pdf", contest: "TIMO", year: 2022, level: "grade-1", round: "Final" });
  assert.deepEqual(sourcePaperSlots("TIMO", levels, [paper]), [{ level: "timo-main-heat-grade-1", year: 2022, round: "Final" }]);
  const held: CoverageQuiz = { topicId: "timo-main-heat-grade-1", quizId: "timo-final-grade-1", title: "TIMO (codemath-vn/2025/a.pdf)", storedYear: "2022", storedRound: "Final" };
  assert.equal(matchSourceCandidates("TIMO", buildContestCoverage(levels, [held], null), [paper]).catalog[0].status, "in-quizzes");
});

test("offers source papers for missing slots and expects slots a source paper shows were held", () => {
  const levels = [{ topicId: "itmc-main-grade-2", title: "Grade 2", order: 1 }, { topicId: "itmc-main-grade-4", title: "Grade 4", order: 2 }];
  const quizzes: CoverageQuiz[] = [
    { topicId: "itmc-main-grade-2", quizId: "itmc-grade-2-2020", title: "Grade 2 2020" },
    { topicId: "itmc-main-grade-4", quizId: "itmc-grade-4-2019", title: "Grade 4 2019" },
  ];
  const files = [
    file("gmaths-edu-vn", "Grade-2_ITMC2019.pdf", { sha256: "a" }),
    file("monsu-vn", "Grade-2_ITMC2019.pdf", { sha256: "a" }),
    file("gmaths-edu-vn", "Grade-3_ITMC2019.pdf"),
    file("codemath-vn", "Tong_hop_de_thi_ITMC_khoi_4.pdf"),
    file("monsu-vn", "Answer-for-Grade-2-ITMC2019.pdf"),
  ];
  const coverage = buildContestCoverage(levels, quizzes, null, sourcePaperSlots("ITMC", levels, files));
  // Grade 2 starts in 2020 by its quizzes, but a 2019 paper exists, so 2019 is missing.
  const grade2 = coverage.cells.find(cell => cell.level === "itmc-main-grade-2" && cell.year === 2019)!;
  assert.equal(grade2.status, "missing");
  const result = matchSourceCandidates("ITMC", coverage, files);
  const offered = result.cells[coverageCellKey("itmc-main-grade-2", 2019, "")];
  assert.deepEqual(offered.map(item => [item.match, item.path]), [["exact", "gmaths-edu-vn/undated/Grade-2_ITMC2019.pdf"]]);
  assert.deepEqual(result.cells[coverageCellKey("itmc-main-grade-4", 2020, "")].map(item => item.match), ["undated"]);
  const status = Object.fromEntries(result.catalog.map(item => [item.path!.split("/").pop(), item.status]));
  assert.equal(status["Grade-3_ITMC2019.pdf"], "no-topic");
  assert.equal(status["Answer-for-Grade-2-ITMC2019.pdf"], "not-paper");
  assert.equal(status["Grade-2_ITMC2019.pdf"], "fills-missing");
});

test("an exam of a PDF takes the PDF's type, contest and grade, but keeps its own year and round", async () => {
  const { manualFactsFor } = await import("../src/features/topics/domain/contest-source-candidates.js");
  const stored = { "a.pdf": { contest: "TIMO", level: "grade-5", round: "Pre-NE", year: 2020 }, "a.pdf#30-34": { round: "Final" } };
  assert.deepEqual(manualFactsFor(stored, { path: "a.pdf", url: "", pages: [30, 34] }), { contest: "TIMO", level: "grade-5", round: "Final" });
  assert.deepEqual(manualFactsFor(stored, { path: "a.pdf", url: "", pages: [10, 14] }), { contest: "TIMO", level: "grade-5" });
  assert.deepEqual(manualFactsFor(stored, { path: "a.pdf", url: "" }), stored["a.pdf"]);
});

test("the contests are those the source files name and those added by hand", async () => {
  const { contestsNamed } = await import("../src/features/topics/domain/contest-source-candidates.js");
  const file = (name: string, extra = {}) => ({ siteId: "s", siteName: "S", url: `https://x/${name}`, folder: "codemath-vn", path: `codemath-vn/${name}`, ...extra });
  const named = contestsNamed([file("TIMO-2022-Khoi-4.pdf"), file("de-thi-asmo.pdf", { contest: "asmo" }), file("so-tay.pdf")], ["Big Bay Bei"]);
  assert.deepEqual([...named], [["BIG BAY BEI", 0], ["TIMO", 1], ["ASMO", 1]]);
});

test("a file named …-KEY is an answer key", async () => {
  const { sourceFileFacts } = await import("../src/features/topics/domain/contest-source-candidates.js");
  const facts = sourceFileFacts({ siteId: "s", siteName: "S", url: "https://x/k.pdf", folder: "codemath-vn", path: "codemath-vn/2026/other-codemath-vn-2-DE-THI-TIMO-1-VONG-QUOC-TE-2025-2026-KEY.pdf" });
  assert.equal(facts.kind, "answers");
});

test("a compilation's exams take the round of their section, as the source site page shows it", () => {
  const pdf = { siteId: "codemath-vn-2", siteName: "Codemath", url: "https://x/timo1.pdf", path: "codemath-vn/timo1.pdf", folder: "codemath-vn",
    label: "Tài liệu ôn tập TIMO 2020 khối 1" };
  const exams = examFiles(pdf, [
    { pages: [1, 4], heading: "ĐỀ SỐ 1: Đề thi Vòng loại quốc gia" },
    { pages: [5, 8], heading: "ĐỀ SỐ 2" },
    { pages: [9, 12], heading: "ĐỀ SỐ 3: 2019 National Examinations" },
  ]);
  assert.deepEqual(exams.map(exam => sourceFileFacts(exam).round), ["Pre-NE", "Pre-NE", undefined]);
  // A round set by hand still wins.
  assert.equal(sourceFileFacts({ ...exams[1], manual: { round: "main" } }).round, undefined);
});

test("the same file on several sites is catalogued once, the other copies kept on it", () => {
  const coverage = buildContestCoverage([], [], null);
  const facts = { label: "Grade-5_ITMC2019.pdf", year: 2019, sha256: "same" };
  const gmaths = file("gmaths-edu-vn", "other-gmaths-edu-vn-Grade-5_ITMC2019.pdf", facts);
  const monsu = file("monsu-vn", "other-monsu-vn-Grade-5_ITMC2019.pdf", facts);
  const { catalog } = matchSourceCandidates("ITMC", coverage, [gmaths, monsu]);
  assert.equal(catalog.length, 1);
  assert.deepEqual(catalog[0].twins?.map(twin => twin.path), [monsu.path]);
});

test("a backup's copy has no site page: the identical copy on a source site is kept and opens there", () => {
  const coverage = buildContestCoverage([], [], null);
  const facts = { label: "grade-5-1.pdf", year: 2019, sha256: "same" };
  const backup = { ...file("getgo-v3-backup", "itmc/2019/grade-5-1.pdf", facts), noSitePage: true as const };
  const site = file("monsu-vn", "other-monsu-vn-Grade-5_ITMC2019.pdf", facts);
  const { catalog } = matchSourceCandidates("ITMC", coverage, [backup, site]);
  assert.equal(catalog[0].siteId, "monsu-vn");
  assert.equal(onSitePage(backup)?.siteId, undefined);
  assert.equal(onSitePage(backup, [site])?.siteId, "monsu-vn");
});

test("files cut out of one PDF share its link: the same pages are one paper, different pages are two", () => {
  const coverage = buildContestCoverage([], [], null);
  const cut = (name: string, year: number, pages: string, sha256: string) => ({ ...file("seamo", name, { year, level: "paper-a", contest: "SEAMO", sha256 }),
    url: "https://example.org/all.pdf", label: `all.pdf (codemath-vn/undated/all.pdf, pages ${pages})` });
  const first = cut("a-2019.pdf", 2019, "33–37", "a"), again = cut("a-2019-2.pdf", 2019, "33–37", "b"), second = cut("a-2020.pdf", 2020, "38–43", "c");
  const { catalog } = matchSourceCandidates("SEAMO", coverage, [first, again, second]);
  assert.deepEqual(catalog.map(item => [item.path, item.twins?.map(twin => twin.path)]), [[first.path, [again.path]], [second.path, undefined]]);
});

test("identical PDFs share one read, so their exams are listed once; a copy with facts set by hand is the one kept", async () => {
  const { sharedReads } = await import("../src/features/topics/repository/contest-source-candidates-repository.js");
  const first = file("codemath-vn", "all.pdf", { sha256: "same" }), again = file("toanolympic-vn", "all.pdf", { sha256: "same" });
  const old = { pageCount: 9, pages: [], upgraded: true as const }, fresh = { pageCount: 9, pages: [] }, title = { pageCount: 9, pages: [], partial: true };
  assert.equal(sharedReads([first, again], new Map([[first.path!, old], [again.path!, fresh]])).get("same"), fresh);
  assert.equal(sharedReads([first, again], new Map([[first.path!, title], [again.path!, old]])).get("same"), old);
  assert.equal(sharedReads([first, again], new Map([[again.path!, fresh]])).get("same"), fresh);
  const facts = { label: "Grade-5_ITMC2019.pdf", year: 2019, sha256: "same" };
  const { catalog } = matchSourceCandidates("ITMC", buildContestCoverage([], [], null),
    [file("gmaths-edu-vn", "a.pdf", facts), { ...file("monsu-vn", "b.pdf", facts), manual: { level: "grade-6" } }]);
  assert.deepEqual(catalog.map(item => [item.siteId, item.facts.level]), [["monsu-vn", "grade-6"]]);
});
