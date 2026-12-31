import assert from "node:assert/strict";
import test from "node:test";
import {
  archiveRelativePath, choosePaper, classifyPdfLinks, kangarooPakistanYearPages, levelFromLabel,
} from "../src/features/source-pdf-sync/domain/source-pdf-sync.js";

const pakistan2005 = `<a href="https://ikmc.kangaroo.org.pk/uploads/ikmc/documents/6b8dbb3d4f197be43bd9342c96c893e0.pdf">Class 7-8_IKMC 2005</a>
<a href="/uploads/ikmc/documents/a36c.pdf">Answer Key_IKMC 2005</a>`;
const pakistan2022 = `<a href="/uploads/ikmc/documents/1-PreEcolier.pdf">CLASS 1-2</a><a href="/uploads/ikmc/documents/e-Student.pdf">CLASS 11, 12 &amp; 13</a>`;
const matematica = `<a href="/en/docs/kangaroo/enunciados/2025/2025_Kadett.pdf">Test</a><a href="/en/docs/kangaroo/enunciados/2009/2009_Answers.pdf">Answers</a>`;

test("reads Kangaroo Pakistan year pages", () => {
  const pages = kangarooPakistanYearPages(`<a href="/docs/3322">IKMC 2022</a><a href="/poster/3159">POSTER</a><a href="/docs/3198">IKMC 2005</a>`, "https://ikmc.kangaroo.org.pk/past_papers/3162");
  assert.deepEqual(pages, [{ year: 2005, url: "https://ikmc.kangaroo.org.pk/docs/3198" }, { year: 2022, url: "https://ikmc.kangaroo.org.pk/docs/3322" }]);
});

test("classifies levels from class ranges and level names", () => {
  assert.equal(levelFromLabel("Class 7-8_IKMC 2005"), "cadet");
  assert.equal(levelFromLabel("CLASS 11, 12 & 13"), "student");
  assert.equal(levelFromLabel("2014_Felix.pdf"), "pre-ecolier");
  assert.equal(levelFromLabel("2025_Kadett.pdf"), "cadet");
  assert.equal(levelFromLabel("1-Ecolier.pdf"), "ecolier");
  assert.equal(levelFromLabel("Answer Key_IKMC 2005"), null);
});

test("archives papers and answer keys by year, level and site", () => {
  const papers = [
    ...classifyPdfLinks(pakistan2005, "https://ikmc.kangaroo.org.pk/docs/3198", "kangaroo-pakistan", 2005),
    ...classifyPdfLinks(pakistan2022, "https://ikmc.kangaroo.org.pk/docs/3322", "kangaroo-pakistan", 2022),
    ...classifyPdfLinks(matematica, "https://www.matematica.pt/en/useful/kangaroo-questions.php", "matematica-pt"),
  ];
  assert.deepEqual(papers.map(archiveRelativePath), [
    "sources/ikmc/2005/cadet-pakistan.pdf", "sources/ikmc/2005/answers-pakistan.pdf",
    "sources/ikmc/2022/pre-ecolier-pakistan.pdf", "sources/ikmc/2022/student-pakistan.pdf",
    "sources/ikmc/2025/cadet-matematica.pdf", "sources/ikmc/2009/answers-matematica.pdf",
  ]);
  const euro = choosePaper({ topicId: "ikmc-main-cadet", quizId: "a", title: "Cadet 2025 Euro", year: 2025, level: "cadet", euro: true }, papers);
  assert.ok("paper" in euro && euro.paper.site === "matematica-pt");
  const plain = choosePaper({ topicId: "ikmc-main-cadet", quizId: "b", title: "Cadet 2005", year: 2005, level: "cadet", euro: false }, papers);
  assert.ok("paper" in plain && plain.paper.site === "kangaroo-pakistan");
  const fallback = choosePaper({ topicId: "ikmc-main-cadet", quizId: "c", title: "Cadet 2025", year: 2025, level: "cadet", euro: false }, papers);
  assert.ok("paper" in fallback && fallback.paper.site === "matematica-pt");
  assert.ok("skip" in choosePaper({ topicId: "ikmc-main-junior", quizId: "d", title: "Junior 2025 Euro", year: 2025, level: "junior", euro: true }, papers));
});

test("plans archive papers into V3 without duplicating existing quizzes", async () => {
  const { planArchiveImport, quizEdition } = await import("../src/features/source-pdf-sync/domain/source-pdf-sync.js");
  assert.equal(quizEdition("Cadet 2020 Euro"), "euro");
  assert.equal(quizEdition("PreEcolier 2012 (1)"), "");
  assert.equal(quizEdition("Ecolier 2006 USA"), "usa");
  const existing = [
    { topicId: "ikmc-main-benjamin", quizId: "b05", title: "Benjamin 2005 Inter", year: 2005, sourceSha256: "x" },
    { topicId: "ikmc-main-ecolier", quizId: "e06", title: "Ecolier 2006 USA", year: 2006 },
    { topicId: "ikmc-main-benjamin", quizId: "b03", title: "Benjamin 2003 Euro", year: 2003 },
  ];
  const taken = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const plan = (level: string, year: number, site: "kangaroo-pakistan" | "matematica-pt", sha256 = `${level}${year}${site}`) =>
    planArchiveImport({ level: level as never, year, site, file: "f.pdf", sha256 }, existing, taken);
  assert.ok("skip" in plan("cadet", 2010, "kangaroo-pakistan", "x"), "same PDF");
  assert.ok("skip" in plan("benjamin", 2005, "kangaroo-pakistan"), "plain slot already taken by Inter");
  assert.deepEqual(plan("ecolier", 2006, "kangaroo-pakistan"), { import: { topicId: "ikmc-main-ecolier", quizId: "ikmc-ecolier-2006", title: "Ecolier 2006" } });
  assert.ok("skip" in plan("benjamin", 2003, "matematica-pt"), "Euro slot taken");
  assert.deepEqual(plan("benjamin", 2005, "matematica-pt"), { import: { topicId: "ikmc-main-benjamin", quizId: "ikmc-benjamin-2005-euro", title: "Benjamin 2005 Euro" } });
});

test("plans papers of any contest into that contest's own V3 topic", async () => {
  const { planArchiveImport, archiveTopicId, archiveContestFolder } = await import("../src/features/source-pdf-sync/domain/source-pdf-sync.js");
  const existing = [{ topicId: "ikmc-main-cadet", quizId: "ikmc-cadet-2023", title: "Cadet 2023", year: 2023 }];
  const taken = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const plan = (contest: string, level: string | undefined, year: number) =>
    planArchiveImport({ contest, level, year, site: "kangaroo-pakistan", file: "f.pdf", sha256: `${contest}${level}${year}` }, existing, taken);
  assert.deepEqual(plan("iksc", "cadet", 2023), { import: { topicId: "iksc-main-cadet", quizId: "iksc-cadet-2023", title: "IKSC Cadet 2023" } },
    "an IKMC quiz of the same level and year is a different paper");
  assert.deepEqual(plan("iklc", "pre-ecolier", 2024), { import: { topicId: "iklc-main-pre-ecolier", quizId: "iklc-pre-ecolier-2024", title: "IKLC PreEcolier 2024" } });
  assert.deepEqual(plan("hippo", "category-3", 2022), { import: { topicId: "hippo-main-category-3", quizId: "hippo-category-3-2022", title: "HIPPO Category 3 2022" } });
  assert.deepEqual(plan("teen-eagle", undefined, 2021), { import: { topicId: "teen-eagle-main", quizId: "teen-eagle-2021", title: "TEEN-EAGLE 2021" } });
  assert.equal(archiveTopicId(undefined, "junior"), "ikmc-main-junior");
  assert.equal(archiveContestFolder("iksc"), "IKSC");
});

test("filters archive papers by the folders chosen for an import", async () => {
  const { paperInFolders, parseArchiveImportRequest, collapseFolderSelection, normalizeSourceRelativePath } = await import("../src/features/source-pdf-sync/domain/source-pdf-browser.js");
  assert.equal(paperInFolders("sources/ikmc/2009/benjamin-matematica.pdf", ["ikmc/2009"]), true);
  assert.equal(paperInFolders("sources/ikmc/2019/benjamin-matematica.pdf", ["ikmc/2009"]), false, "a folder name is not a prefix match");
  assert.equal(paperInFolders("sources/ikmc/2010/cadet-pakistan.pdf", ["ikmc"]), true);
  assert.equal(paperInFolders("sources/ikmc/2010/cadet-pakistan.pdf", undefined), true, "older jobs import everything");
  assert.deepEqual(collapseFolderSelection(["ikmc/2009", "ikmc", "ikmc/2010", "other/2001"]), ["ikmc", "other/2001"]);
  assert.deepEqual(parseArchiveImportRequest({ includeFolders: ["ikmc/2010", "ikmc\\2009", "ikmc/2010"], aiProvider: "codex" }),
    { includeFolders: ["ikmc/2009", "ikmc/2010"], aiProvider: "codex", dynamic: false });
  assert.throws(() => parseArchiveImportRequest({ includeFolders: [], aiProvider: "auto" }));
  assert.throws(() => parseArchiveImportRequest({ includeFolders: ["ikmc"], aiProvider: "gpt" }));
  assert.throws(() => normalizeSourceRelativePath("ikmc/../../secrets"));
  assert.throws(() => normalizeSourceRelativePath("/etc"));
});

test("persists an exact PDF selection without widening the archive job", async () => {
  const { archiveImportMatcher, folderSelectionKey, parseArchiveImportRequest } = await import("../src/features/source-pdf-sync/domain/source-pdf-browser.js");
  const chosen = "ikmc/2009/ecolier-pakistan.pdf";
  const request = parseArchiveImportRequest({ includeFiles: [chosen, chosen.replaceAll("/", "\\")], aiProvider: "codex" });
  assert.deepEqual(request, { includeFiles: [chosen], aiProvider: "codex", dynamic: false });
  const match = archiveImportMatcher(JSON.parse(JSON.stringify(request)));
  assert.equal(match(`sources/${chosen}`), true);
  assert.equal(match("sources/ikmc/2009/pre-ecolier-pakistan.pdf"), false);
  assert.equal(match("sources/ikmc/2010/ecolier-pakistan.pdf"), false);
  assert.equal(match("sources/ikmc/2009/ecolier-matematica.pdf"), false);
  assert.equal(archiveImportMatcher({ includeFiles: [] })(`sources/${chosen}`), false);
  assert.equal(archiveImportMatcher({ includeFolders: ["ikmc/2009"] })(`sources/${chosen}`), true);
  assert.notEqual(folderSelectionKey(request), folderSelectionKey({
    includeFiles: ["ikmc/2009/pre-ecolier-pakistan.pdf"], aiProvider: "codex",
  }));
  assert.throws(() => parseArchiveImportRequest({ includeFiles: [chosen, "../extra.pdf"], aiProvider: "auto" }));
  assert.throws(() => parseArchiveImportRequest({ includeFiles: [], aiProvider: "auto" }));
});

test("an archive paper with its own title is a distinct quiz even when its level and year are taken", async () => {
  const { planArchiveImport } = await import("../src/features/source-pdf-sync/domain/source-pdf-sync.js");
  const existing = [{ topicId: "itmc-main-grade-2", quizId: "itmc-grade-2-2020", title: "Grade 2 Exam 1", year: 2020, sourceSha256: "a" }];
  const taken = new Set(["itmc-main-grade-2/itmc-grade-2-2020"]);
  const plan = planArchiveImport({ contest: "itmc", level: "grade-2", year: 2020, site: "kangaroo-pakistan", file: "f.pdf", sha256: "b", title: "Grade 2 Exam 2" }, existing, taken);
  assert.deepEqual(plan, { import: { topicId: "itmc-main-grade-2", quizId: "itmc-grade-2-2020-2", title: "Grade 2 Exam 2" } });
  const same = planArchiveImport({ contest: "itmc", level: "grade-2", year: 2020, site: "kangaroo-pakistan", file: "f.pdf", sha256: "a", title: "Grade 2 Exam 1" }, existing, taken);
  assert.ok("skip" in same);
});

test("a local folder source needs no address and reads papers from their paths", async () => {
  const { folderFileEntry, parseSourceSiteInput } = await import("../src/features/source-sites/domain/source-sites.js");
  assert.deepEqual(parseSourceSiteInput({ kind: "folder", name: "SEAMO papers", folder: "seamo", url: "ignored" }),
    { kind: "folder", name: "SEAMO papers", url: "", fileTypes: ["pdf"], folder: "seamo", classification: "generic", notes: undefined });
  assert.throws(() => parseSourceSiteInput({ kind: "folder", name: "x", folder: "ikmc" }));
  const entry = folderFileEntry("2019/paper-a-1.pdf", "seamo-papers");
  assert.equal(entry.year, 2019);
  assert.equal(entry.level, "paper-a");
  assert.equal(folderFileEntry("Grade 5 2018.pdf", "itmc-papers").year, 2018);
  assert.equal(folderFileEntry("Grade 5 2018.pdf", "itmc-papers").level, "grade-5");
});

test("an archive import is Static only unless Dynamic code is asked for", async () => {
  const { parseArchiveImportRequest, archiveImportWithDynamic, archiveImportJobDescription, folderSelectionKey } = await import("../src/features/source-pdf-sync/domain/source-pdf-browser.js");
  const plain = parseArchiveImportRequest({ includeFiles: ["seamo/2019/paper-a-1.pdf"], aiProvider: "auto" });
  const dynamic = parseArchiveImportRequest({ includeFiles: ["seamo/2019/paper-a-1.pdf"], aiProvider: "auto", dynamic: true });
  assert.equal(plain.dynamic, false);
  assert.equal(dynamic.dynamic, true);
  assert.notEqual(folderSelectionKey(plain), folderSelectionKey(dynamic));
  assert.equal(archiveImportWithDynamic(plain), false);
  // Jobs saved before the option existed keep generating Dynamic code.
  assert.equal(archiveImportWithDynamic({ includeFiles: [] }), true);
  assert.match(archiveImportJobDescription(plain), /Static only/);
});

test("an archive import without its own provider follows the AI provider setting", async () => {
  const { parseArchiveImportRequest, archiveImportJobDescription } = await import("../src/features/source-pdf-sync/domain/source-pdf-browser.js");
  const request = parseArchiveImportRequest({ includeFiles: ["ikmc/2025/benjamin-1.pdf"], dynamic: false });
  assert.equal("aiProvider" in request, false);
  assert.doesNotMatch(archiveImportJobDescription(request), /Auto|Codex|Claude/);
});

test("plans undated papers into V3 without making up a year", async () => {
  const { planArchiveImport } = await import("../src/features/source-pdf-sync/domain/source-pdf-sync.js");
  const existing = [{ topicId: "mathx-vn-main", quizId: "mathx-vn-2020", title: "MATHX-VN 2020", year: 2020 }];
  const taken = new Set(existing.map((quiz) => `${quiz.topicId}/${quiz.quizId}`));
  const plan = (file: string, label?: string, sha256 = file) =>
    planArchiveImport({ contest: "mathx-vn", site: "kangaroo-pakistan", file, sha256, ...(label ? { label } : {}) }, existing, taken);
  assert.deepEqual(plan("undated/other-mathx-vn-1.pdf", "Tính nhanh phân số"),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-1", title: "Tính nhanh phân số" } });
  assert.deepEqual(plan("undated/other-mathx-vn-5-de-luyen-tap-toan-9.pdf", "TẢI 10 ĐỀ (PDF)"),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-5-de-luyen-tap-toan-9", title: "MATHX-VN 5 De Luyen Tap Toan 9", fromFile: true } });
  // Two undated papers never count as the same slot; the second file with the same name gets its own id.
  assert.deepEqual(plan("other/other-mathx-vn-1.pdf", undefined, "other-sha"),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-1-2", title: "MATHX-VN 1", fromFile: true } });
  assert.ok("skip" in planArchiveImport({ contest: "mathx-vn", site: "kangaroo-pakistan", file: "x.pdf", sha256: "x" },
    [{ topicId: "mathx-vn-main", quizId: "mathx-vn-x", title: "X", sourceSha256: "x" }], new Set()), "same PDF is still skipped");
  // A dated paper keeps its year-based id and title.
  assert.deepEqual(planArchiveImport({ contest: "mathx-vn", year: 2021, site: "kangaroo-pakistan", file: "2021/a.pdf", sha256: "d" }, existing, taken),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-2021", title: "MATHX-VN 2021" } });
});

test("papers of a generic site never share a year slot; answer keys are not papers", async () => {
  const { planArchiveImport, isAnswerKeyFile } = await import("../src/features/source-pdf-sync/domain/source-pdf-sync.js");
  const existing: Array<{ topicId: string; quizId: string; title: string; year?: number; sourceSha256?: string }> = [];
  const taken = new Set<string>();
  const plan = (file: string, label: string) => {
    const result = planArchiveImport({ contest: "mathx-vn", year: 2026, site: "kangaroo-pakistan", file, sha256: file, label, generic: true }, existing, taken);
    if ("import" in result) existing.push({ ...result.import, year: 2026, sourceSha256: file });
    return result;
  };
  assert.deepEqual(plan("2026/other-mathx-vn-de-kiem-tra-cuoi-hk1-toan-5-ha-noi-2026-2027-ecd39.pdf", "TẢI ĐỀ THI (PDF)"),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-de-kiem-tra-cuoi-hk1-toan-5-ha-noi-2026-2027-ecd39", title: "MATHX-VN De Kiem Tra Cuoi Hk1 Toan 5 Ha Noi 2026 2027 Ecd39", fromFile: true } });
  assert.deepEqual(plan("2026/other-mathx-vn-de-khao-sat-hsg-toan-9.pdf", "Đề khảo sát HSG Toán 9"),
    { import: { topicId: "mathx-vn-main", quizId: "mathx-vn-de-khao-sat-hsg-toan-9", title: "Đề khảo sát HSG Toán 9" } });
  assert.ok(isAnswerKeyFile("2026/other-mathx-vn-dap-an-de-on-tap-hk1-toan-8-mathx-bcf29.pdf", "TẢI ĐÁP ÁN – BIỂU ĐIỂM (PDF)", "mathx-vn"));
  assert.ok(isAnswerKeyFile("2025/other-mathx-vn-loi-giai-de-hsg-toan-9-ha-noi-2025-2026-f942b.pdf", undefined, "mathx-vn"));
  assert.ok(isAnswerKeyFile("2016/x.pdf", "Đáp án đề thi IMSO môn Toán 2016"));
  assert.ok(!isAnswerKeyFile("2026/other-mathx-vn-mathx-de-toan-vao-lop-6-cau-giay-2026-loi-giai-c49cb.pdf", "mathx-de-toan-vao-lop-6-cau-giay-2026-loi-giai-c49cb.pdf", "mathx-vn"));
  assert.ok(!isAnswerKeyFile("2026/other-mathx-vn-de-on-tap-hk1-toan-8-mathx-f8ec8.pdf", "TẢI 10 ĐỀ ÔN THI (PDF)", "mathx-vn"));
});
