import assert from "node:assert/strict";
import test from "node:test";
import { buildContestCoverage, coverageCellKey, detectRound } from "../src/features/topics/domain/contest-coverage.js";
import { matchSourceCandidates, sourceFileFacts, sourcePaperSlots, type SourceCandidateFile } from "../src/features/topics/domain/contest-source-candidates.js";
import { pdfOutline, summarizePage } from "../src/features/topics/domain/source-pdf-exams.js";

const title = "Tổng hợp đề thi kỳ thi ITMC khối 4";
const contents = {
  pageCount: 9,
  pages: [
    summarizePage(1, `${title}\n1\nĐỀ SỐ 01:\n2018 Preliminary National Examinations (Pre-NE)\n1. Question one`),
    summarizePage(2, `${title}\n2\n3. Question three`),
    summarizePage(3, `${title}\n3\nĐỀ SỐ 02:\n2019 National Examinations\nCâu 1: ...`),
    summarizePage(6, `${title}\n6\n12. Last question\nĐỀ SỐ 03:\n2019 Preliminary National Examinations (Pre-NE)\n1. ...`),
  ],
};

test("finds the exams of a compilation with their pages and headings", () => {
  const outline = pdfOutline(contents);
  assert.equal(outline.title, title);
  assert.deepEqual(outline.exams.map(exam => exam.pages), [[1, 2], [3, 6], [6, 9]]);
  assert.equal(outline.exams[0].heading, "ĐỀ SỐ 01: 2018 Preliminary National Examinations (Pre-NE)");
});

test("reads contest, year, level and round from an exam heading", () => {
  const [first, second] = pdfOutline(contents).exams;
  const file = (exam: typeof first): SourceCandidateFile => ({ siteId: "codemath-vn-2", siteName: "codemath.vn", url: "", path: "codemath-vn/undated/x.pdf",
    folder: "codemath-vn", documentTitle: title, pages: exam.pages, heading: exam.heading });
  assert.deepEqual(sourceFileFacts(file(first)), { contest: "ITMC", year: 2018, level: "grade-4", paperRound: "Pre-NE", kind: "paper" });
  assert.deepEqual(sourceFileFacts(file(second)), { contest: "ITMC", year: 2019, level: "grade-4", kind: "paper" });
  assert.equal(detectRound("Grade 6 Pre NE"), "Pre-NE");
  assert.equal(detectRound("Grade 6 2019"), undefined);
});

test("keeps rounds apart in coverage and matches an exam to its round", () => {
  // TIMO: its qualifying round is one of its own, while ITMC's Pre-NE papers are in the national round.
  const timoTitle = title.replace("ITMC", "TIMO");
  const levels = [{ topicId: "timo-main-grade-4", title: "Grade 4", order: 1 }];
  const quizzes = [{ topicId: "timo-main-grade-4", quizId: "timo-grade-4-2019", title: "Grade 4 2019" }];
  const files = pdfOutline(contents).exams.map((exam): SourceCandidateFile => ({ siteId: "codemath-vn-2", siteName: "codemath.vn", url: "",
    path: "codemath-vn/undated/x.pdf", folder: "codemath-vn", documentTitle: timoTitle, pages: exam.pages, heading: exam.heading }));
  const coverage = buildContestCoverage(levels, quizzes, null, sourcePaperSlots("TIMO", levels, files));
  assert.deepEqual(coverage.rounds, ["", "Pre-NE"]);
  const cell = (year: number, round: string) => coverage.cells.find(item => coverageCellKey(item.level, item.year, item.region, item.round) === coverageCellKey("timo-main-grade-4", year, "", round))!;
  assert.equal(cell(2019, "").status, "have");
  assert.equal(cell(2018, "Pre-NE").status, "missing");
  assert.equal(cell(2019, "Pre-NE").status, "missing");
  assert.equal(cell(2018, "").status, "not-expected");
  const matched = matchSourceCandidates("TIMO", coverage, files);
  assert.deepEqual(matched.cells[coverageCellKey("timo-main-grade-4", 2018, "", "Pre-NE")].map(item => [item.match, item.pages]), [["exact", [1, 2]]]);
});

test("reads a file of no known contest only in part, then whole once its title names the contest", async () => {
  const { pdfsToRead } = await import("../src/features/topics/repository/contest-source-candidates-repository.js");
  const known: SourceCandidateFile = { siteId: "gmaths", siteName: "", url: "", path: "g/Tong_hop_de_thi_ITMC_khoi_4.pdf", folder: "g" };
  const unknown: SourceCandidateFile = { siteId: "gmaths", siteName: "", url: "", path: "g/CG_-_TH_LTT.pdf", folder: "g" };
  const other: SourceCandidateFile = { siteId: "elsewhere", siteName: "", url: "", path: "e/x.pdf", folder: "e" };
  assert.deepEqual(pdfsToRead("ITMC", [known, unknown, other]), [{ file: known.path }, { file: unknown.path, firstPages: 2 }]);
  const identified = { ...unknown, documentTitle: "Đề thi ITMC khối 4 năm 2021", partlyRead: true };
  assert.deepEqual(pdfsToRead("ITMC", [{ ...known, documentTitle: title }, identified]), [{ file: unknown.path }]);
});

test("skips a table of contents and stops a heading at the first section", () => {
  const outline = pdfOutline({ pageCount: 8, pages: [
    summarizePage(1, "Tổng hợp đề thi kỳ thi ITMC khối 2\nMỤC LỤC\nĐỀ SỐ 01: ............ 3\nĐỀ SỐ 02 ............ 8"),
    summarizePage(2, "Mục lục\nĐề01\nĐề02\nĐề03\nĐề04"),
    summarizePage(3, "Tổng hợp\nĐỀ SỐ 01:\n2018 Preliminary National Examinations (Pre-NE)\nPart I For question 1 – 12, each correct answer scores 2"),
    summarizePage(6, "Tổng hợp\nĐỀ SỐ 02\n1st International Talent Mathematics Contest 2019\nPart 1: Questions no. 1-12"),
  ] });
  assert.deepEqual(outline.exams.map(exam => [exam.pages, exam.heading]), [
    [[3, 5], "ĐỀ SỐ 01: 2018 Preliminary National Examinations (Pre-NE)"],
    [[6, 8], "ĐỀ SỐ 02 1st International Talent Mathematics Contest 2019"],
  ]);
  const exam = (heading: string, name: string): SourceCandidateFile => ({ siteId: "s", siteName: "", url: "", path: `m/${name}`, folder: "m",
    documentTitle: "", pages: [3, 5], heading });
  assert.equal(sourceFileFacts(exam(outline.exams[0].heading, "Tong_hop_de_thi_ITMC_khoi_2.pdf")).kind, "paper");
  assert.equal(sourceFileFacts(exam("Đề 01", "mathx-10-de-thi-thu-itmc-lop5.pdf")).kind, "practice");
  // A review book's exam that names the year it was set is a real paper.
  assert.equal(sourceFileFacts({ ...exam(outline.exams[1].heading, "Tong_hop_de_thi_ITMC_khoi_5.pdf"), documentTitle: "Tài liệu ôn tập ITMC khối 5" }).kind, "paper");
});

test("reads a title drawn as a picture from the first page's banner", () => {
  const banner = "Thailand Mathematics\n2018 Preliminary National\nExaminations (Pre-NE)\nGRADE 5\nJM";
  const contents = { pageCount: 4, pages: [summarizePage(1, "1. What is 2 + 3?\nA. 4 B. 5", banner)] };
  const outline = pdfOutline(contents);
  assert.match(outline.title, /^Thailand Mathematics 2018 Preliminary National Examinations \(Pre-NE\) GRADE 5 · /);
  const file: SourceCandidateFile = { siteId: "itmc-papers", siteName: "ITMC papers", url: "", path: "itmc/2018/grade-5-1.pdf", folder: "itmc",
    contest: "ITMC", year: 2018, level: "grade-5", documentTitle: outline.title };
  assert.equal(sourceFileFacts(file).paperRound, "Pre-NE");
});

test("a paper's instructions on its first lines do not make it an answer key", () => {
  const file: SourceCandidateFile = { siteId: "itmc-papers", siteName: "ITMC papers", url: "", path: "itmc/2018/grade-5-1.pdf", folder: "itmc",
    contest: "ITMC", year: 2018, level: "grade-5", documentTitle: "Questions Paper Grade 5 · Part I: Write the answer in the box" };
  assert.equal(sourceFileFacts(file).kind, "paper");
  assert.equal(sourceFileFacts({ ...file, path: "itmc/2018/Answer-grade-5.pdf" }).kind, "answers");
  assert.equal(sourceFileFacts({ ...file, documentTitle: "Tổng hợp đề thi ITMC khối 5" }).kind, "compilation");
});

test("answer sheet instructions a site lists with the answers are other documents", () => {
  const file: SourceCandidateFile = { siteId: "itmc-vn", siteName: "itmc.vn", url: "", path: "itmc-vn/2023/9._HD_DIEN_PHIEU_TLTN_ITMC_2023_CHUAN.pdf", folder: "itmc-vn", level: "answers" };
  assert.equal(sourceFileFacts(file).kind, "other");
  // As the site lists it: its link text says "Answer Sheet", and its banner "ITMC ROUND 4 … ANSWER SHEET".
  assert.equal(sourceFileFacts({ ...file, label: "Instructions for Completing the Multiple-Choice Answer Sheet", documentTitle: "ITMC ROUND 4 ANSWER SHEET" }).kind, "other");
  assert.equal(sourceFileFacts({ ...file, path: "itmc-vn/2023/Answer-Grade-5.pdf" }).kind, "answers");
});

test("a running header does not hide where an exam starts, and an answer key at the back is not more exams", () => {
  const header = (page: number) => `${page - 1}\nKỲ THI OLYMPIC TOÁN HỌC QUỐC TẾ TIMO (Thailand)\nFERMAT Education: Số 6A1`;
  const page = (number: number, text: string) => summarizePage(number, `${header(number)}\n${text}`);
  const outline = pdfOutline({ pageCount: 12, version: 4, pages: [
    page(1, "TÀI LIỆU ÔN TẬP TIMO KHỐI 5"), page(2, "MỤC LỤC"),
    page(3, "ĐỀ SỐ 1: Đề thi vòng loại quốc gia 2020-2021\nLogical Thinking / Tư duy lô-gic\n1. Question"), page(4, "15."),
    page(5, "ĐỀ SỐ 2\nLogical Thinking\n1. Question"), page(6, "12."), page(7, "18."),
    page(8, "ĐÁP ÁN THAM KHẢO\nĐỀ SỐ 1: Vòng loại quốc gia 2020-2021\nLogical Thinking"),
    page(9, "ĐỀ SỐ 2\nLogical Thinking"), page(10, "HEAT ROUND ANSWER SHEET"), page(11, "THÔNG TIN LIÊN HỆ"), page(12, ""),
  ] });
  assert.deepEqual(outline.exams.map(exam => exam.pages), [[3, 4], [5, 7]]);
});

test("a version 3 summary of a compilation is shown with its answer key marked, until it is read again", async () => {
  const { upgradedPdfSummary, pdfOutline } = await import("../src/features/topics/domain/source-pdf-exams.js");
  const page = (n: number, head: string[], starts: string[][] = []) => ({ page: n, head, starts });
  const old = { version: 3, pageCount: 8, pages: [
    page(1, ["TIMO 2022"]), page(2, ["ĐỀ SỐ 1: Vòng loại"], [["ĐỀ SỐ 1: Vòng loại"]]), page(3, ["1. Find"]),
    page(4, ["ĐỀ SỐ 2: Vòng loại"], [["ĐỀ SỐ 2: Vòng loại"]]), page(5, ["2. Find"]),
    page(6, ["ĐÁP ÁN THAM KHẢO", "PRELIMINARY ROUND", "ĐỀ SỐ 1"], [["ĐỀ SỐ 1"]]), page(7, ["ĐỀ SỐ 2"], [["ĐỀ SỐ 2"]]), page(8, ["Contacts"]),
  ] };
  assert.deepEqual(pdfOutline(upgradedPdfSummary(old)).exams.map(exam => exam.pages), [[2, 3], [4, 5]]);
});

test("a version 3 compilation whose answer key repeats the first exam's heading ends before it", async () => {
  const { upgradedPdfSummary, pdfOutline } = await import("../src/features/topics/domain/source-pdf-exams.js");
  const header = ["KỲ THI OLYMPIC TOÁN HỌC QUỐC TẾ TIMO", "FERMAT Education"];
  const page = (n: number, starts: string[][] = []) => ({ page: n, head: [String(n), ...header], starts });
  const old = { version: 3, pageCount: 9, pages: [
    page(1), page(2, [["ĐỀ SỐ 1: Đề thi Vòng loại quốc gia 2020 -", "2021"]]), page(3), page(4, [["ĐỀ SỐ 2", "Logic"]]), page(5),
    page(6, [["ĐỀ SỐ 1: Đề thi Vòng loại quốc gia 2020 -", "Number theory"]]), page(7, [["ĐỀ SỐ 2"]]), page(8), page(9),
  ] };
  assert.deepEqual(pdfOutline(upgradedPdfSummary(old)).exams.map(exam => exam.pages), [[2, 3], [4, 5]]);
});

test("Vietnam's national qualifier is the preliminary round, its national final the Heat round", () => {
  assert.equal(detectRound("ĐỀ SỐ 1: Đề thi vòng loại quốc gia năm học 2020 - 2021"), "Pre-NE");
  assert.equal(detectRound("HEAT ROUND / VÒNG CHUNG KẾT QUỐC GIA ĐỀ SỐ 1: Đề thi Vòng Chung kết quốc gia"), "Heat");
  assert.equal(detectRound("Vòng chung kết quốc tế"), "Final");
});

test("a version 3 answer key of a page per exam is found back to its first exam, before the repeat", async () => {
  const { upgradedPdfSummary, pdfOutline } = await import("../src/features/topics/domain/source-pdf-exams.js");
  const header = ["KỲ THI OLYMPIC TOÁN HỌC QUỐC TẾ TIMO", "FERMAT Education"];
  const page = (n: number, starts: string[][] = []) => ({ page: n, head: [String(n), ...header], starts });
  const old = { version: 3, pageCount: 12, pages: [
    page(1), page(2, [["ĐỀ SỐ 1: Đề thi Vòng loại quốc gia năm học 2020 - 2021"]]), page(3), page(4, [["ĐỀ SỐ 2"]]), page(5),
    page(6, [["ĐỀ SỐ 1: Đề thi Vòng Chung kết quốc gia 2020"]]), page(7), page(8, [["ĐỀ SỐ 2"]]),
    page(9, [["ĐỀ SỐ 1: Đề thi Vòng loại quốc gia Năm học 2020 -"]]), page(10, [["ĐỀ SỐ 2"]]),
    page(11, [["ĐỀ SỐ 1: Đề thi Vòng Chung kết quốc gia 2020"]]), page(12, [["ĐỀ SỐ 2"]]),
  ] };
  assert.deepEqual(pdfOutline(upgradedPdfSummary(old)).exams.map(exam => exam.pages), [[2, 3], [4, 5], [6, 7], [8, 8]]);
});
