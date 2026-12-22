import assert from "node:assert/strict";
import test from "node:test";
import { describe } from "../src/features/source-sites/main/source-site-pdf-facts.js";
import type { SourceSiteFile } from "../src/features/source-sites/domain/source-sites.js";
import { summarizePage } from "../src/features/topics/domain/source-pdf-exams.js";

const site = { id: "gmaths-edu-vn", name: "gmaths.edu.vn", folder: "gmaths-edu-vn" };
const row: SourceSiteFile = { key: "gmaths-edu-vn/undated/itmc.pdf", path: "gmaths-edu-vn/undated/itmc.pdf", name: "itmc.pdf", url: "https://example.org/itmc.pdf",
  bytes: 1, extension: "pdf", status: "ready" };
const title = "Tổng hợp đề thi kỳ thi ITMC khối 4";

test("a PDF with several quizzes becomes a row per quiz, each with its year, level and round", () => {
  const rows = describe(site, row, { pageCount: 9, pages: [
    summarizePage(1, `${title}\n1\nĐỀ SỐ 01:\n2018 Preliminary National Examinations (Pre-NE)\n1. Question one`),
    summarizePage(3, `${title}\n3\nĐỀ SỐ 02:\n2019 National Examinations\nCâu 1: ...`),
  ] });
  assert.deepEqual(rows.map(item => [item.key, item.contest, item.year, item.level, item.round, item.pages, item.pdfRead]), [
    [`${row.key}#1-2`, "ITMC", 2018, "grade-4", "Pre-NE", [1, 2], "whole"],
    [`${row.key}#3-9`, "ITMC", 2019, "grade-4", undefined, [3, 9], "whole"],
  ]);
});

test("an unread file keeps one row, with what its name tells", () => {
  const [only] = describe(site, { ...row, name: "Grade-6_ITMC2019_Pre-NE.pdf", path: "gmaths-edu-vn/2019/Grade-6_ITMC2019_Pre-NE.pdf" }, undefined);
  assert.deepEqual([only.contest, only.year, only.level, only.round, only.pdfRead, only.kind], ["ITMC", 2019, "grade-6", "Pre-NE", undefined, "quiz"]);
  assert.equal(describe(site, { ...row, name: "Answer-for-Grade-8_ITMC2019.pdf", path: "gmaths-edu-vn/2019/Answer-for-Grade-8_ITMC2019.pdf" }, undefined)[0].kind, "answers");
  assert.equal(describe(site, { ...row, name: "form.xlsx", path: "gmaths-edu-vn/form.xlsx", extension: "xlsx" }, undefined)[0].kind, "other");
});

test("facts set by hand win over what the name and the PDF tell, for the file or one of its quizzes", () => {
  const read = { pageCount: 9, pages: [
    summarizePage(1, `${title}\n1\nĐỀ SỐ 01:\n2018 Preliminary National Examinations (Pre-NE)\n1. Question one`),
    summarizePage(3, `${title}\n3\nĐỀ SỐ 02:\n2019 National Examinations\nCâu 1: ...`),
  ] };
  const rows = describe(site, row, read, {
    [row.path]: { region: "Vietnam", level: "grade-5" },
    [`${row.path}#1-2`]: { round: "main", year: 2017 },
    [`${row.path}#3-9`]: { contest: "seamo", level: "paper-a", kind: "practice" },
  });
  assert.deepEqual(rows.map(item => [item.contest, item.year, item.level, item.round, item.region, item.kind]), [
    // The PDF's grade reaches every quiz; its region does not, a quiz's region being its own.
    ["ITMC", 2017, "grade-5", undefined, undefined, "quiz"],
    ["SEAMO", 2019, "paper-a", undefined, undefined, "practice"],
  ]);
  assert.deepEqual(rows[0].manual, { level: "grade-5", round: "main", year: 2017 });
  const sheet = describe(site, { ...row, name: "form.xlsx", path: "gmaths-edu-vn/form.xlsx", extension: "xlsx" }, undefined, { "gmaths-edu-vn/form.xlsx": { kind: "answers" } });
  assert.equal(sheet[0].kind, "answers");
});

test("facts cleared by hand leave the row empty, whatever the name tells", () => {
  const named = { ...row, name: "Grade-6_ITMC2019_Pre-NE.pdf", path: "gmaths-edu-vn/2019/Grade-6_ITMC2019_Pre-NE.pdf", year: 2019, level: "grade-6" };
  const [only] = describe(site, named, undefined, { [named.path]: { round: "", year: 0, level: "" } });
  assert.deepEqual([only.contest, only.year, only.level, only.round], ["ITMC", undefined, undefined, undefined]);
});

test("a quiz whose heading names no round is in the round of the quiz before it", () => {
  const rows = describe(site, row, { pageCount: 9, pages: [
    summarizePage(1, `${title}\nĐỀ SỐ 1: Đề thi Vòng loại quốc gia 2020\n1. Question`),
    summarizePage(3, `${title}\nĐỀ SỐ 2\n1. Question`),
    summarizePage(5, `${title}\nĐỀ SỐ 1: Vòng Chung kết\n1. Question`),
    summarizePage(7, `${title}\nĐỀ SỐ 2\n1. Question`),
  ] }, { [`${row.path}#7-9`]: { round: "" } });
  assert.deepEqual(rows.map(item => item.round), ["Pre-NE", "Pre-NE", "Final", undefined]);
});
