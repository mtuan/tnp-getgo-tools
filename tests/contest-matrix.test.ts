import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, withDistinct, withDuplicate } from "../src/features/topics/domain/contest-coverage.js";
import { contestMatrix, fileItemKey, matrixCellKey } from "../src/features/topics/domain/contest-matrix.js";
import type { CatalogFile } from "../src/features/topics/domain/contest-source-candidates.js";

const file = (name: string, facts: CatalogFile["facts"], extra: Partial<CatalogFile> = {}): CatalogFile =>
  ({ siteId: extra.siteId ?? "codemath-vn-2", siteName: "Codemath", url: `https://x/${name}`, folder: "codemath-vn", path: `codemath-vn/${name}`, facts, status: "no-topic", ...extra });

test("a contest not started: its source papers by round, grade and year, copies of a paper kept together", () => {
  const coverage = buildContestCoverage([], [], null);
  const catalog = [
    file("timo5.pdf", { contest: "TIMO", kind: "compilation", level: "grade-5", year: 2020, round: "Pre-NE" }, { pages: [13, 16], heading: "ĐỀ SỐ 1: Vòng loại" }),
    file("timo5.pdf", { contest: "TIMO", kind: "compilation", level: "grade-5", year: 2020, round: "Pre-NE" }, { pages: [17, 20], heading: "ĐỀ SỐ 2" }),
    file("timo5-copy.pdf", { contest: "TIMO", kind: "compilation", level: "grade-5", year: 2020, round: "Pre-NE" }, { pages: [3, 6], heading: "ĐỀ SỐ 2", siteId: "other" }),
    file("timo4.pdf", { contest: "TIMO", kind: "paper", level: "grade-4", year: 2019, round: "Pre-NE" }),
    file("timo-heat-5.pdf", { contest: "TIMO", kind: "paper", level: "grade-5", year: 2019, round: "Heat" }),
    file("timo-undated.pdf", { contest: "TIMO", kind: "paper", level: "grade-3" }),
    file("answers.pdf", { contest: "TIMO", kind: "answers", level: "grade-5", year: 2020 }),
  ];
  const matrix = contestMatrix("TIMO", { ...coverage, sources: { catalog, cells: {}, scanned: { files: 7, papers: 4 } } });
  assert.deepEqual(matrix.columns.map(column => column.key), ["Pre-NE|grade-4", "Pre-NE|grade-5", "Heat|grade-5"]);
  assert.deepEqual(matrix.years, [2020, 2019]);
  const cell = matrix.cells[matrixCellKey("Pre-NE", "grade-5", 2020)];
  assert.equal(cell.status, "available");
  assert.deepEqual(cell.papers.map(paper => [paper.name, paper.copies.length]), [["#1", 1], ["#2", 2]]);
  assert.equal(cell.duplicate, true);
  // Grade 4 sat the preliminary round in 2019 and the round was held in 2020: its 2020 paper is missing.
  assert.equal(matrix.cells[matrixCellKey("Pre-NE", "grade-4", 2020)].status, "missing");
  assert.equal(matrix.cells[matrixCellKey("Heat", "grade-5", 2020)], undefined);
  assert.deepEqual(matrix.unplaced.files.map(item => item.path), ["codemath-vn/timo-undated.pdf"]);
  assert.deepEqual(matrix.others.map(item => item.path), ["codemath-vn/answers.pdf"]);
});

test("a started contest: a paper with a quiz of it is converted, a slot with no paper and no quiz is missing", () => {
  const level = { topicId: "itmc-grade-4", title: "Grade 4", order: 1 };
  const quiz = { topicId: "itmc-grade-4", quizId: "grade-4-2019", title: "Grade 4 2019", sourceSha256: "abc" };
  const coverage = buildContestCoverage([level], [quiz], { from: 2018, to: 2019 });
  const catalog = [file("g4-2019.pdf", { contest: "ITMC", kind: "paper", level: "grade-4", year: 2019 }, { sha256: "abc" })];
  const matrix = contestMatrix("ITMC", { ...coverage, sources: { catalog, cells: {}, scanned: { files: 1, papers: 1 } } });
  const held = matrix.cells[matrixCellKey("", "grade-4", 2019)];
  assert.equal(held.status, "done");
  assert.equal(held.papers[0].quizzes[0].quizId, "grade-4-2019");
  assert.equal(matrix.cells[matrixCellKey("", "grade-4", 2018)].status, "missing");
});

test("a copy marked as a duplicate leaves the cell's papers and is listed with the one kept", () => {
  const coverage = buildContestCoverage([], [], null);
  const a = file("ikmc-a.pdf", { contest: "IKMC", kind: "paper", level: "ecolier", year: 2015 });
  const b = file("ikmc-b.pdf", { contest: "IKMC", kind: "paper", level: "ecolier", year: 2015 });
  const sources = { catalog: [a, b], cells: {}, scanned: { files: 2, papers: 2 } };
  const before = contestMatrix("IKMC", { ...coverage, sources }).cells[matrixCellKey("", "ecolier", 2015)];
  assert.equal(before.duplicate, true);
  const duplicates = withDuplicate([], fileItemKey(b), fileItemKey(a));
  const cell = contestMatrix("IKMC", { ...coverage, duplicates, sources }).cells[matrixCellKey("", "ecolier", 2015)];
  assert.equal(cell.duplicate, false);
  assert.deepEqual(cell.papers.map(paper => paper.copies.map(copy => copy.path)), [["codemath-vn/ikmc-a.pdf"]]);
  assert.deepEqual(cell.marked.map(entry => [entry.key, entry.keep]), [[fileItemKey(b), fileItemKey(a)]]);
  assert.deepEqual(withDuplicate(duplicates, fileItemKey(b), null), []);
});

test("byte-identical files on two sites are one copy of the paper, the other kept beside it", () => {
  const coverage = buildContestCoverage([], [], null);
  const a = file("itmc-5.pdf", { contest: "ITMC", kind: "paper", level: "grade-5", year: 2019 }, { sha256: "same" });
  const b = file("other-itmc-5.pdf", { contest: "ITMC", kind: "paper", level: "grade-5", year: 2019 }, { sha256: "same", siteId: "monsu-vn" });
  const cell = contestMatrix("ITMC", { ...coverage, sources: { catalog: [a, b], cells: {}, scanned: { files: 2, papers: 2 } } }).cells[matrixCellKey("", "grade-5", 2019)];
  assert.deepEqual(cell.papers.map(paper => paper.copies.length), [1]);
  assert.deepEqual(cell.papers[0].twins[fileItemKey(a)].map(twin => twin.siteId), ["monsu-vn"]);
  assert.equal(cell.duplicate, false);
});

test("two copies checked to be different papers are both kept and counted; a new copy brings the warning back", () => {
  const coverage = buildContestCoverage([], [], null);
  const facts = { contest: "IKMC", kind: "paper", level: "pre-ecolier", year: 2024 } as const;
  const a = file("pre-2024-euro.pdf", facts);
  const b = file("pre-2024.pdf", facts);
  const distinct = withDistinct([], fileItemKey(b), fileItemKey(a), true);
  const cellOf = (catalog: CatalogFile[]) => contestMatrix("IKMC", { ...coverage, distinct, sources: { catalog, cells: {}, scanned: { files: 3, papers: 3 } } })
    .cells[matrixCellKey("", "pre-ecolier", 2024)];
  const cell = cellOf([a, b]);
  assert.equal(cell.duplicate, false);
  assert.deepEqual(cell.papers.map(paper => paper.copies.length), [1, 1]);
  assert.deepEqual(cell.distinct, [[fileItemKey(a), fileItemKey(b)].sort()]);
  // A third copy, not checked against the others yet: the cell warns again.
  assert.equal(cellOf([a, b, file("pre-2024-new.pdf", facts)]).duplicate, true);
  assert.deepEqual(withDistinct(distinct, fileItemKey(a), fileItemKey(b), false), []);
});

test("two quizzes of a cell checked to be different papers stop the warning", () => {
  const level = { topicId: "ikmc-pre-ecolier", title: "Pre-Ecolier", order: 1 };
  const quizzes = ["euro", "main"].map(id => ({ topicId: "ikmc-pre-ecolier", quizId: `2024-${id}`, title: id, year: 2024 }));
  const coverage = buildContestCoverage([level], quizzes, { from: 2024, to: 2024 });
  const key = matrixCellKey("", "pre-ecolier", 2024);
  assert.equal(contestMatrix("IKMC", coverage).cells[key].duplicate, true);
  const distinct = withDistinct([], "quiz:ikmc-pre-ecolier/2024-euro", "quiz:ikmc-pre-ecolier/2024-main", true);
  assert.equal(contestMatrix("IKMC", { ...coverage, distinct }).cells[key].duplicate, false);
});

test("an exam cut out of a compilation is that exam: its quiz converts it", () => {
  const level = { topicId: "seamo-main-paper-a", title: "PAPER A", order: 1 };
  const quiz = { topicId: level.topicId, quizId: "a-2019", title: "PAPER A 2019", year: 2019, sourceSha256: "cut" };
  const coverage = buildContestCoverage([level], [quiz], { from: 2019, to: 2019 });
  const facts = { contest: "SEAMO", kind: "paper", level: "paper-a", year: 2019 } as const;
  const exam = (number: number, pages: [number, number]) => file("all.pdf", facts, { pages, heading: `ĐỀ SỐ ${number}`, sha256: "all" });
  const cut = file("paper-a-3.pdf", facts, { path: "seamo/2019/paper-a-3.pdf", sha256: "cut", label: "all.pdf (codemath-vn/all.pdf, pages 33–37)" });
  const cellOf = (catalog: CatalogFile[]) => contestMatrix("SEAMO", { ...coverage, sources: { catalog, cells: {}, scanned: { files: catalog.length, papers: catalog.length } } })
    .cells[matrixCellKey("", "paper-a", 2019)];
  const cell = cellOf([cut, exam(6, [33, 37])]);
  assert.equal(cell.status, "done");
  assert.deepEqual(cell.papers.map(paper => [paper.name, paper.copies.length, paper.quizzes.map(item => item.quizId)]), [["#6", 1, ["a-2019"]]]);
  // One paper, not two copies to choose between, whichever is listed first.
  assert.equal(cell.duplicate, false);
  assert.equal(cellOf([exam(6, [33, 37]), cut]).duplicate, false);
  assert.equal(Object.values(cell.papers[0].twins).flat().length, 1);
  assert.equal(cellOf([exam(6, [33, 37]), cut, file("other.pdf", facts, { heading: "ĐỀ SỐ 6" })]).duplicate, true);
  // Beside another exam it still joins only its own.
  const both = cellOf([exam(5, [27, 32]), exam(6, [33, 37]), cut]);
  assert.deepEqual(both.papers.map(paper => [paper.name, paper.copies.length]), [["#5", 1], ["#6", 1]]);
  assert.deepEqual(both.papers[1].quizzes.map(item => item.quizId), ["a-2019"]);
});

test("two exams with different numbers are two papers, and a file that is no cut-out of one stays apart", () => {
  const coverage = buildContestCoverage([], [], null);
  const facts = { contest: "SEAMO", kind: "paper", level: "paper-a", year: 2019 } as const;
  const exam = (number: number, pages: [number, number]) => file("all.pdf", facts, { pages, heading: `ĐỀ SỐ ${number}` });
  const papersOf = (catalog: CatalogFile[]) => contestMatrix("SEAMO", { ...coverage, sources: { catalog, cells: {}, scanned: { files: catalog.length, papers: catalog.length } } })
    .cells[matrixCellKey("", "paper-a", 2019)].papers.map(paper => [paper.name, paper.copies.length]);
  assert.deepEqual(papersOf([exam(5, [27, 32]), exam(6, [33, 37])]), [["#5", 1], ["#6", 1]]);
  assert.deepEqual(papersOf([exam(6, [33, 37]), file("plain.pdf", facts)]), [["", 1], ["#6", 1]]);
});

test("an exam marked as a duplicate takes its cut-out along, unless the cut-out is the one kept", () => {
  const coverage = buildContestCoverage([], [], null);
  const facts = { contest: "SEAMO", kind: "paper", level: "paper-a", year: 2020 } as const;
  const exam = file("all.pdf", facts, { pages: [38, 43], heading: "ĐỀ SỐ 7" });
  const cut = file("paper-a-3.pdf", facts, { path: "seamo/2020/paper-a-3.pdf", label: "all.pdf (codemath-vn/all.pdf, pages 38–43)" });
  const own = file("own.pdf", facts);
  const copiesOf = (keep: CatalogFile) => contestMatrix("SEAMO", { ...coverage, duplicates: withDuplicate([], fileItemKey(exam), fileItemKey(keep)),
    sources: { catalog: [exam, cut, own], cells: {}, scanned: { files: 3, papers: 3 } } }).cells[matrixCellKey("", "paper-a", 2020)].papers.flatMap(paper => paper.copies.map(copy => copy.path));
  assert.deepEqual(copiesOf(own), [own.path]);
  assert.deepEqual(copiesOf(cut), [cut.path, own.path]);
});

test("files whose names give different exam numbers are papers of their own; a file with no number stays a copy", () => {
  const facts = { contest: "TIMO", kind: "paper", level: "grade-4", round: "Pre-NE" } as const;
  const named = (name: string, year: number, extra: Partial<CatalogFile> = {}) => file(name, { ...facts, year }, { sha256: name, ...extra });
  const matrix = contestMatrix("TIMO", { ...buildContestCoverage([], [], null), sources: { catalog: [
    named("Toan_Timo_lop_4_de_1_.pdf", 2025), named("Toan_Timo_lop_4_de_2_.pdf", 2025), named("copy/Toan_Timo_lop_4_de_1_.pdf", 2025),
    named("MATHX_TIMO_LOP_4_CA_1_DE_THI_VONG_LOAI_TIMO_NAM_2026.pdf", 2026), named("MATHX_TIMO_LOP_4_CA_2_DE_THI_VONG_LOAI_TIMO_NAM_2026.pdf", 2026),
    named("all.pdf", 2026, { heading: "ĐỀ SỐ 2", pages: [5, 9] }),
    named("LOP_4_DE_VONG_LOAI_SO_1_2024.pdf", 2024), named("LOP_4_DE_VONG_LOAI_SO_2_2024.pdf", 2024), named("LOP_4_2024.pdf", 2024),
    named("LOP_4_DE_THI_VONG_LOAI_TIMO_DE_2_NAM_2023.pdf", 2023), named("LOP_4_DE_THI_VONG_LOAI_TIMO_NAM_2023.pdf", 2023),
  ], cells: {}, scanned: { files: 0, papers: 0 } } });
  const papers = (year: number) => matrix.cells[matrixCellKey("Pre-NE", "grade-4", year)].papers.map(paper => [paper.name, paper.copies.length]);
  assert.deepEqual(papers(2025), [["#1", 2], ["#2", 1]]);
  // The compilation's exam 2 is not the file named "CA 2".
  assert.deepEqual(papers(2026), [["#1", 1], ["#2", 1], ["#2", 1]]);
  assert.deepEqual(papers(2024), [["#1", 2], ["#2", 1]]);
  assert.deepEqual(papers(2023), [["", 2]]);
});

test("a quiz checked to differ from a PDF settles it for the PDF the quiz was made from", () => {
  const level = { topicId: "sasmo-grade-2", title: "Grade 2", order: 1 };
  const facts = { contest: "SASMO", kind: "paper", level: "grade-2", year: 2019 } as const;
  const a = file("a.pdf", facts, { sha256: "a" });
  const b = file("b.pdf", facts, { sha256: "b" });
  const c = file("c.pdf", facts, { sha256: "c" });
  const key = "quiz:sasmo-grade-2/2019";
  const cellOf = (catalog: CatalogFile[], marks: CatalogFile[], sourceSha256?: string) => {
    const quiz = { topicId: level.topicId, quizId: "2019", title: "2019", year: 2019, ...sourceSha256 ? { sourceSha256 } : {} };
    const distinct = marks.reduce<ReturnType<typeof withDistinct>>((list, item) => withDistinct(list, key, fileItemKey(item), true), []);
    return contestMatrix("SASMO", { ...buildContestCoverage([level], [quiz], { from: 2019, to: 2019 }), distinct,
      sources: { catalog, cells: {}, scanned: { files: catalog.length, papers: catalog.length } } }).cells[matrixCellKey("", "grade-2", 2019)];
  };
  const papers = (cell: ReturnType<typeof cellOf>) => cell.papers.map(paper => [paper.copies.map(copy => copy.sha256).join(), paper.quizzes.length]);
  assert.equal(cellOf([a, b], [], "a").duplicate, true);
  // Settled, whichever PDF is listed first and with or without the quiz's hash; the other PDF is still to convert.
  for (const cell of [cellOf([a, b], [b], "a"), cellOf([b, a], [b], "a"), cellOf([a, b], [b])]) {
    assert.equal(cell.duplicate, false);
    assert.deepEqual(papers(cell), [["a", 1], ["b", 0]]);
    assert.equal(cell.status, "available");
  }
  // A PDF not checked against the quiz still warns, and the quiz stays with its own PDF.
  const open = cellOf([a, b, c], [b], "a");
  assert.deepEqual(open.undecided, [[fileItemKey(a), fileItemKey(c)], [fileItemKey(b), fileItemKey(c)]]);
  assert.deepEqual(papers(cellOf([a, b, c], [b, c], "a")), [["a", 1], ["b,c", 0]]);
});
