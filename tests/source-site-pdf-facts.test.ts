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
