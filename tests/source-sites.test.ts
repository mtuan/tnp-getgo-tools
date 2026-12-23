import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { extractLinks } from "../src/features/source-pdf-sync/domain/source-pdf-sync.js";
import {
  archiveFileName, archiveFolderFor, bySiteActivity, findRenderedSiteFiles, findSiteFiles, followLinks, googleDriveFileId, looksLikeKangaroo, parseSourceSiteInput, sameSitePages, seededSourceSites, type FoundSourceFile,
} from "../src/features/source-sites/domain/source-sites.js";
import {
  createSourceSite, deleteSourceSite, readArchiveIndex, readScanResult, readSourceSites, updateSourceSite, writeArchiveIndex,
  setDeadLink,
} from "../src/features/source-sites/main/source-sites-repository.js";
import { downloadSourceSiteFiles, rescanSourceSites, scanStartPages } from "../src/features/source-sites/main/source-site-scan.js";
import { dispositionName, rawHeaders, type DownloadResponse } from "../src/features/source-sites/main/download-response.js";

const pakistan = seededSourceSites[0];

test("reads links after an unclosed anchor and resolves them against <base href>", () => {
  const html = `<base href='https://www.matematica.pt/en/'><a href="#">menu<a href="docs/2009/2009_Kadett.pdf"><h3>Test</h3></a>`;
  assert.deepEqual(extractLinks(html, "https://www.matematica.pt/en/useful/kangaroo-questions.php"), [
    { href: "https://www.matematica.pt/en/#", text: "menu" },
    { href: "https://www.matematica.pt/en/docs/2009/2009_Kadett.pdf", text: "Test" },
  ]);
});

test("finds a site's files and the pages its follow pattern opens", () => {
  const index = `<a href="/docs/3322">IKMC 2022</a><a href="/poster/1">Poster</a><a href="https://other.org/docs/1">Other host</a>`;
  assert.deepEqual(followLinks(index, pakistan.url, pakistan.followPattern), [{ url: "https://ikmc.kangaroo.org.pk/docs/3322", year: 2022 }]);
  const page = `<a href="/uploads/a-Cadet.pdf">CLASS 7-8</a><a href="/uploads/key.pdf">Answer key</a><a href="/uploads/notes.docx">Notes</a>`;
  const files = findSiteFiles(page, "https://ikmc.kangaroo.org.pk/docs/3322", pakistan, 2022);
  assert.deepEqual(files.map(file => [file.level, file.year, archiveFileName(file, pakistan)]), [
    ["cadet", 2022, "2022/cadet-pakistan.pdf"], ["answers", 2022, "2022/answers-pakistan.pdf"],
  ]);
  const generic = { classification: "generic" as const, fileTypes: ["pdf", "docx"], indexSite: "lt" };
  assert.deepEqual(findSiteFiles(page, "https://x.org/", generic).map(file => archiveFileName(file, generic)),
    ["undated/other-lt-a-Cadet.pdf", "undated/other-lt-key.pdf", "undated/other-lt-notes.docx"]);
});

test("validates site input", () => {
  assert.throws(() => parseSourceSiteInput({ name: "A", url: "ftp://x", fileTypes: ["pdf"], folder: "a" }), /http/);
  assert.throws(() => parseSourceSiteInput({ name: "A", url: "https://x.org", fileTypes: ["pdf"], folder: "lt", classification: "kangaroo" }), /ikmc/);
  assert.throws(() => parseSourceSiteInput({ name: "A", url: "https://x.org", fileTypes: ["pdf"], folder: "a", followPattern: "(" }), /regular expression/);
  assert.deepEqual(parseSourceSiteInput({ name: " Kengura ", url: "https://kengura.lt", fileTypes: [".PDF"], folder: "kengura", classification: "generic" }),
    { name: "Kengura", url: "https://kengura.lt/", followPattern: undefined, render: undefined, revealClick: undefined, downloadPattern: undefined, fileTypes: ["pdf"], folder: "kengura", classification: "generic", notes: undefined });
});

async function tempRepository() {
  return fs.mkdtemp(path.join(os.tmpdir(), "source-sites-"));
}

test("seeds, creates, edits and removes sites in sources/sites.json", async () => {
  const root = await tempRepository();
  assert.deepEqual((await readSourceSites(root)).map(site => site.id), ["kangaroo-pakistan", "matematica-pt", "kangaroopakistan-org"]);
  const created = await createSourceSite(root, { name: "Kengura LT", url: "https://kengura.lt", fileTypes: ["pdf"], folder: "kengura", classification: "generic" });
  assert.equal(created.id, "kengura-lt");
  assert.equal((await createSourceSite(root, { name: "Kengura LT", url: "https://kengura.lt/2", fileTypes: ["pdf"], folder: "kengura" })).id, "kengura-lt-2");
  assert.equal((await updateSourceSite(root, "kengura-lt", { ...created, name: "Kengūra" })).name, "Kengūra");
  await deleteSourceSite(root, "kengura-lt-2");
  assert.deepEqual((await readSourceSites(root)).map(site => site.id), ["kangaroo-pakistan", "matematica-pt", "kangaroopakistan-org", "kengura-lt"]);
});

test("a scan only lists files; a download fetches the chosen ones and records same-bytes files as aliases", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "Demo", url: "https://demo.org/papers", fileTypes: ["pdf"], folder: "demo", classification: "generic" });
  const pdf = (text: string) => Buffer.from(`%PDF-1.4 ${text} ${"x".repeat(300)}`);
  await fs.mkdir(path.join(root, "sources", "demo", "2020"), { recursive: true });
  await fs.writeFile(path.join(root, "sources", "demo", "2020", "old.pdf"), pdf("old"));
  await writeArchiveIndex(root, "demo", [{ year: 2020, site: site.id, url: "https://demo.org/old-2020.pdf", file: "2020/old.pdf", bytes: 1 }]);
  const pages: Record<string, string | Buffer> = {
    "https://demo.org/papers": `<a href="/old-2020.pdf">2020</a><a href="/copy-2020.pdf">2020 copy</a><a href="/new-2021.pdf">2021</a><a href="/x/9/download">2022 paper</a>`,
    "https://demo.org/copy-2020.pdf": pdf("old"),
    "https://demo.org/new-2021.pdf": pdf("new"),
  };
  const requested: string[] = [];
  const realFetch = globalThis.fetch;
  const fetchResponse = async (url: string) => {
    requested.push(url);
    const body = pages[url];
    return body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { headers: { "content-type": typeof body === "string" ? "text/html" : "application/pdf" } });
  };
  globalThis.fetch = fetchResponse;
  const tasks = new Map<string, { label: string; status: string; detail?: string; completed?: number; total?: number }>();
  const progress = {
    checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {},
    tasks: {
      define: async (list: Array<{ id: string; label: string }>) => { for (const task of list) tasks.set(task.id, { label: task.label, status: "pending" }); },
      start: async (id: string) => { tasks.get(id)!.status = "running"; },
      update: async (id: string, update: { completed?: number; total?: number }) => { Object.assign(tasks.get(id)!, update); },
      finish: async (id: string, status: string, detail?: string) => Object.assign(tasks.get(id)!, { status, detail }),
    },
  };
  try {
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 3, notDownloaded: 2 });
    assert.deepEqual(requested, ["https://demo.org/papers", "https://demo.org/"], "the start page, then the home page");
    assert.deepEqual((await readScanResult(root, site.id))?.files.map(file => file.url).length, 3);
    assert.deepEqual(await downloadSourceSiteFiles(root, site.id, ["https://demo.org/copy-2020.pdf", "https://demo.org/new-2021.pdf", "https://demo.org/old-2020.pdf"], progress, fetchResponse, { delayMs: 0, backoffMs: 0, maxRefusals: 3 }),
      { downloaded: 1, duplicates: 1, failed: 0 });
    assert.deepEqual([...tasks].map(([url, task]) => [url, task.status]), [
      ["https://demo.org/copy-2020.pdf", "skipped"], ["https://demo.org/new-2021.pdf", "completed"],
    ]);
    assert.ok(!requested.includes("https://demo.org/old-2020.pdf"));
    const downloaded = tasks.get("https://demo.org/new-2021.pdf")!;
    assert.ok(downloaded.completed && downloaded.completed === downloaded.total, "byte progress reaches the file's size");
    const index = await readArchiveIndex(root, "demo");
    assert.deepEqual(index.map(entry => [entry.file, entry.aliases ?? []]), [
      ["2020/old.pdf", ["https://demo.org/copy-2020.pdf"]], ["2021/other-demo-new-2021.pdf", []],
    ]);
    assert.equal((await readSourceSites(root)).find(item => item.id === site.id)?.lastScan?.notDownloaded, 0);
  } finally { globalThis.fetch = realFetch; }
});

test("a download backs off when the site refuses and stops asking after refusals in a row", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "Strict", url: "https://strict.org/papers", fileTypes: ["pdf"], folder: "strict", classification: "generic" });
  const links = Array.from({ length: 6 }, (_, index) => `<a href="/p${index}-2020.pdf">2020 paper ${index}</a>`).join("");
  const requested: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(links, { headers: { "content-type": "text/html" } });
  const browserFetch = async (url: string) => {
    requested.push(url);
    throw new Error(`${url}: HTTP 403`);
  };
  const statuses: string[] = [];
  const progress = {
    checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {},
    tasks: { define: async () => {}, start: async () => {}, update: async () => {}, finish: async (_id: string, status: string) => { statuses.push(status); } },
  };
  try {
    await rescanSourceSites(root, [site.id], progress);
    const urls = Array.from({ length: 6 }, (_, index) => `https://strict.org/p${index}-2020.pdf`);
    assert.deepEqual(await downloadSourceSiteFiles(root, site.id, urls, progress, browserFetch, { delayMs: 0, backoffMs: 0, maxRefusals: 3 }),
      { downloaded: 0, duplicates: 0, failed: 6 });
    assert.equal(requested.filter(url => url.endsWith(".pdf")).length, 6, "three files, each tried twice, then no more requests");
    assert.deepEqual(statuses, ["failed", "failed", "failed", "skipped", "skipped", "skipped"]);
  } finally { globalThis.fetch = realFetch; }
});

test("reads a browser-rendered past-papers page and files other contests in their own folder", () => {
  const site = seededSourceSites[2];
  const card = (level: string, contest: string, grades: string) => `${level} ${contest} ${contest} Class ${grades} PAPER ANSWER KEY`;
  const links = [
    { href: "https://kangaroopakistan.org/api/proxy/website/1/past-papers/15/download", text: "Paper", context: card("ECOLIER", "IKMC", "3-4"), section: "YEAR 2025 17 papers" },
    { href: "https://kangaroopakistan.org/api/proxy/website/1/past-papers/15/answer-key/download", text: "Answer Key", context: card("ECOLIER", "IKMC", "3-4"), section: "YEAR 2025 17 papers" },
    { href: "https://kangaroopakistan.org/api/proxy/website/1/past-papers/52/download", text: "Paper", context: card("ECOLIER", "IKSC", "3-4"), section: "YEAR 2025 17 papers" },
    { href: "https://kangaroopakistan.org/about", text: "About", context: "", section: "" },
  ];
  const files = findRenderedSiteFiles(links, site);
  assert.deepEqual(files.map(file => [file.year, file.level, file.contest, archiveFolderFor(file, site), archiveFileName({ ...file, extension: "pdf" }, site)]), [
    [2025, "ecolier", "IKMC", "ikmc", "2025/ecolier-kangaroopakistan.pdf"],
    [2025, "answers", "IKMC", "ikmc", "2025/ecolier-answers-kangaroopakistan.pdf"],
    [2025, "ecolier", "IKSC", "iksc", "2025/ecolier-kangaroopakistan.pdf"],
  ]);
});

test("a download is stored whatever type the site sends; only its type is worked out", async () => {
  const { downloadedFileType } = await import("../src/features/source-sites/main/source-site-scan.js");
  const bytes = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));
  assert.equal(downloadedFileType(bytes("%PDF-1.7 ..."), "", ""), "pdf");
  assert.equal(downloadedFileType(bytes("\xFF\xD8\xFF\xE0 jpeg"), "pdf", "image/jpeg"), "jpg", "the bytes win over the link's extension");
  assert.equal(downloadedFileType(bytes("PK\x03\x04 ..."), "docx", ""), "docx");
  assert.equal(downloadedFileType(bytes("PK\x03\x04 ..."), "", ""), "zip");
  assert.equal(downloadedFileType(bytes("<!DOCTYPE html>"), "pdf", "text/html"), "html");
  assert.equal(downloadedFileType(bytes("{\"a\":1}"), "", "application/json; charset=utf-8"), "json");
  assert.equal(downloadedFileType(bytes("????"), "", ""), "bin");
});

test("every site downloads through the browser session, including sites with legacy settings", async () => {
  const root = await tempRepository();
  const make = (name: string) => createSourceSite(root, { name, url: `https://${name}.org/papers`, fileTypes: ["pdf"], folder: name, classification: "generic" });
  const legacy = await make("legacy");
  const current = await make("current");
  await fs.writeFile(path.join(root, "sources", "sites.json"), JSON.stringify({ sites: [{ ...legacy, download: "plain" }, current] }));
  const pdf = () => new Response(new Uint8Array(Buffer.from("%PDF-1.7 " + "x".repeat(300))), { headers: { "content-type": "application/pdf" } });
  const realFetch = globalThis.fetch;
  const plainRequests: string[] = [], browserRequests: string[] = [];
  const fetchResponse = async (url: string) => {
    if (!url.endsWith(".pdf")) return new Response(`<a href="/p-2020.pdf">2020 paper</a>`, { headers: { "content-type": "text/html" } });
    plainRequests.push(url); return pdf();
  };
  globalThis.fetch = fetchResponse;
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
  const pacing = { delayMs: 0, backoffMs: 0, maxRefusals: 3 };
  try {
    for (const site of [legacy, current]) {
      await rescanSourceSites(root, [site.id], progress);
      await downloadSourceSiteFiles(root, site.id, [`https://${site.name}.org/p-2020.pdf`], progress, async (url) => { browserRequests.push(url); return pdf(); }, pacing);
    }
    assert.deepEqual(browserRequests, ["https://legacy.org/p-2020.pdf", "https://current.org/p-2020.pdf"]);
    assert.deepEqual(plainRequests, []);
  } finally { globalThis.fetch = realFetch; }
});

test("a site added with only its address takes its name and folder from it and leaves the paper type to the scan", () => {
  assert.deepEqual(parseSourceSiteInput({ url: "https://www.codemath.vn/" }),
    { name: "codemath.vn", url: "https://www.codemath.vn/", followPattern: undefined, render: undefined, revealClick: undefined, downloadPattern: undefined, fileTypes: ["pdf"], folder: "codemath-vn", classification: undefined, notes: undefined });
  assert.equal(parseSourceSiteInput({ url: "https://x.org", classification: "kangaroo" }).folder, "ikmc");
  assert.throws(() => parseSourceSiteInput({ kind: "folder", folder: "seamo" }), /name/);
});

test("opens same-site pages first below the start page, skipping files, other hosts and account pages", () => {
  const links = [
    { href: "https://codemath.vn/", text: "Home" },
    { href: "https://codemath.vn/blog/post", text: "Blog" },
    { href: "https://codemath.vn/de-thi/ikmc-2023#top", text: "Đề thi 2023" },
    { href: "https://codemath.vn/de-thi/a.pdf", text: "PDF" },
    { href: "https://codemath.vn/login", text: "Login" },
    { href: "https://other.vn/de-thi", text: "Other" },
    { href: "mailto:a@b.c", text: "Mail" },
  ];
  assert.deepEqual(sameSitePages(links, "https://codemath.vn/de-thi/"), [
    { url: "https://codemath.vn/de-thi/ikmc-2023", year: 2023 }, { url: "https://codemath.vn/", year: undefined }, { url: "https://codemath.vn/blog/post", year: undefined },
  ]);
});

test("tells Kangaroo papers from other files", () => {
  const site = { url: "https://example.org/papers", name: "example.org" };
  const kangaroo = [{ url: "https://example.org/2020_Kadett.pdf", label: "Känguru 2020 Kadett" }, { url: "https://example.org/2020_Benjamin.pdf", label: "Känguru 2020" }];
  assert.equal(looksLikeKangaroo(kangaroo, site), true);
  assert.equal(looksLikeKangaroo([{ url: "https://example.org/de-1.pdf", label: "Đề thi toán lớp 5" }], site), false);
  assert.equal(looksLikeKangaroo([{ url: "https://example.org/cadet.pdf", label: "Cadet" }], site), false, "a level alone is not Kangaroo");
});

test("a site with no files on its start page has its own pages scanned, and its first scan picks the folder", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { url: "https://codemath.vn/", crawlDepth: 2 });
  assert.deepEqual([site.id, site.name, site.folder, site.classification, site.crawlDepth], ["codemath-vn", "codemath.vn", "codemath-vn", undefined, 2]);
  const pages: Record<string, string> = {
    "https://codemath.vn/": `<a href="/de-thi">Đề thi</a><a href="/de-thi?utm_source=x#top">Đề thi again</a><a href="https://facebook.com/x">FB</a>`,
    "https://codemath.vn/de-thi": `<a href="/files/toan-5-2023.pdf">Toán 5 2023</a><a href="/tin-tuc/de-itmc">ITMC</a>`,
    "https://codemath.vn/tin-tuc/de-itmc": `<a href="https://cdn.codemath.vn/itmc-khoi-2.pdf">Tải xuống</a><a href="/tin-tuc/deeper">Deeper</a>`,
    "https://codemath.vn/tin-tuc/deeper": `<a href="/too-deep.pdf">Too deep</a>`,
  };
  const realFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (url: string | URL | Request) => {
    requested.push(String(url));
    const body = pages[String(url)];
    return body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { headers: { "content-type": "text/html" } });
  };
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
  // What the site page would list each time the scan starts another level of pages.
  const listedDuring: number[] = [];
  progress.report = async (label?: string) => {
    if (label?.includes("from the start page")) listedDuring.push((await readScanResult(root, site.id))?.files.length ?? 0);
  };
  try {
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 2, notDownloaded: 2 }, "two clicks deep, not three");
    assert.deepEqual(listedDuring, [0, 1], "files found so far are listed while the scan runs");
    const [file, second] = (await readScanResult(root, site.id))!.files;
    assert.deepEqual([file.url, file.year, file.level], ["https://codemath.vn/files/toan-5-2023.pdf", 2023, undefined]);
    assert.deepEqual([second.url, second.label], ["https://cdn.codemath.vn/itmc-khoi-2.pdf", "itmc-khoi-2.pdf"]);
    const saved = (await readSourceSites(root)).find(item => item.id === site.id)!;
    assert.deepEqual([saved.classification, saved.folder], ["generic", "codemath-vn"]);
    assert.deepEqual(requested, ["https://codemath.vn/", "https://codemath.vn/de-thi", "https://codemath.vn/tin-tuc/de-itmc"], "each page once");
    // A rerun fetches the start page again and reuses the pages the first scan saved.
    requested.length = 0;
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 2, notDownloaded: 2 });
    assert.deepEqual(requested, ["https://codemath.vn/"]);
    assert.equal(await fs.readFile(path.join(root, "sources", "site-scans", "pages", ".gitignore"), "utf8"), "*\n");
  } finally { globalThis.fetch = realFetch; }
});

test("a page whose links are built with JavaScript is opened in a browser when its HTML lists no files", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { url: "https://kangaroo.example/papers" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<div id=app></div>", { headers: { "content-type": "text/html" } });
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
  const rendered: string[] = [];
  const renderPage = async (url: string) => {
    rendered.push(url);
    return [{ href: "https://kangaroo.example/2024-cadet.pdf", text: "Cadet 2024", context: "", section: "" }];
  };
  try {
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress, renderPage), { found: 1, notDownloaded: 1 });
    assert.deepEqual(rendered, ["https://kangaroo.example/papers", "https://kangaroo.example/"]);
    const saved = (await readSourceSites(root)).find(item => item.id === site.id)!;
    assert.deepEqual([saved.classification, saved.folder], ["kangaroo", "ikmc"]);
    assert.equal((await readScanResult(root, site.id))!.files[0].level, "cadet");
  } finally { globalThis.fetch = realFetch; }
});

test("a file whose link only says Download is labelled by its file name", () => {
  const generic = { classification: "generic" as const, fileTypes: ["pdf"], indexSite: "cm" };
  const html = `<a href="https://cdn.codemath.vn/uploads/ikmc56-so-tay.pdf">Tải về (mở tab mới)</a><a href="/b.pdf">Download</a><a href="/c.pdf">Đề AIMO 2024</a>`;
  assert.deepEqual(findSiteFiles(html, "https://codemath.vn/", generic).map(file => file.label), ["ikmc56-so-tay.pdf", "b.pdf", "Đề AIMO 2024"]);
});

test("link text with a bare percent sign does not stop a scan", () => {
  assert.deepEqual(sameSitePages([{ href: "https://codemath.vn/tin-tuc/a", text: "Đề thi thử 2026 miễn phí 100%" }], "https://codemath.vn/"), [{ url: "https://codemath.vn/tin-tuc/a", year: 2026 }]);
});

test("a busy site is waited out, and its start page falls back to the saved copy", async () => {
  const { openPageFetcher } = await import("../src/features/source-sites/main/page-cache.js");
  const root = await tempRepository();
  let refusals = 2;
  const waits: number[] = [];
  let clock = Date.parse("2026-12-19T00:00:00Z");
  const options = {
    now: () => clock,
    sleep: async (ms: number) => { waits.push(ms); clock += ms; },
    fetchPage: async (url: string) => {
      if (refusals > 0) { refusals -= 1; throw new Error(`${url}: HTTP 429`); }
      return `<a href="/a.pdf">A</a>`;
    },
  };
  const first = await openPageFetcher(root, "busy", options);
  assert.deepEqual(await first.read("https://busy.org/", true), [{ href: "https://busy.org/a.pdf", text: "A" }]);
  assert.deepEqual(waits, [15_000, 30_000]);
  await first.save();
  const second = await openPageFetcher(root, "busy", { ...options, fetchPage: async (url: string) => { throw new Error(`${url}: HTTP 500`); } });
  assert.deepEqual(await second.read("https://busy.org/", true), [{ href: "https://busy.org/a.pdf", text: "A" }], "the saved start page");
  await assert.rejects(second.read("https://busy.org/other"), /HTTP 500/);
});

test("pages saved as HTML by an earlier version are removed", async () => {
  const { openPageFetcher, pageCacheFolder } = await import("../src/features/source-sites/main/page-cache.js");
  const root = await tempRepository();
  const folder = pageCacheFolder(root, "old");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, "a.html"), "<html>");
  await fs.writeFile(path.join(folder, "pages.json"), JSON.stringify({ pages: { "https://old.org/": { fetchedAt: new Date().toISOString(), file: "a.html" } } }));
  const fetcher = await openPageFetcher(root, "old", { fetchPage: async () => `<a href="/x.pdf">X</a>` });
  await fetcher.save();
  assert.deepEqual(await fs.readdir(folder), ["pages.json"]);
});

test("a nested start page is scanned together with the site's home page, each page read once", async () => {
  assert.deepEqual(scanStartPages("https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/"), ["https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/", "https://monsu.vn/"]);
  assert.deepEqual(scanStartPages("https://monsu.vn/"), ["https://monsu.vn/"]);
  assert.deepEqual(scanStartPages("https://monsu.vn/#top"), ["https://monsu.vn/#top"]);
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "monsu.vn", url: "https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/", fileTypes: ["pdf"], folder: "monsu", classification: "generic" });
  const pages: Record<string, string> = {
    "https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/": `<a href="/files/itmc-2023.pdf">ITMC 2023</a><a href="/files/shared-2022.pdf">Shared 2022</a>`,
    "https://monsu.vn/": `<a href="/de-thi">Đề thi</a><a href="/chuyen-muc/tai-lieu/thi-itmc/">ITMC</a>`,
    "https://monsu.vn/de-thi": `<a href="/files/seamo-2024.pdf">SEAMO 2024</a><a href="/files/shared-2022.pdf">Shared again</a>`,
  };
  const realFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (url: string | URL | Request) => {
    requested.push(String(url));
    const body = pages[String(url)];
    return body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { headers: { "content-type": "text/html" } });
  };
  const warnings: string[] = [];
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async (text: string) => { warnings.push(text); } };
  try {
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 3, notDownloaded: 3 });
    assert.deepEqual((await readScanResult(root, site.id))!.files.map(file => file.url),
      ["https://monsu.vn/files/itmc-2023.pdf", "https://monsu.vn/files/shared-2022.pdf", "https://monsu.vn/files/seamo-2024.pdf"]);
    assert.deepEqual(requested, ["https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/", "https://monsu.vn/", "https://monsu.vn/de-thi"], "each page once");
    assert.equal((await readSourceSites(root)).find(item => item.id === site.id)!.url, "https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/", "the saved address is unchanged");
    // A home page that cannot be read is warned about; the nested page's files are still listed. (A second site, so
    // no saved copy of the home page stands in for it.)
    delete pages["https://monsu.vn/"];
    const second = await createSourceSite(root, { name: "monsu.vn", url: site.url, fileTypes: ["pdf"], folder: "monsu", classification: "generic" });
    assert.deepEqual(await rescanSourceSites(root, [second.id], progress), { found: 2, notDownloaded: 2 });
    assert.ok(warnings.some(text => text.includes("https://monsu.vn/ could not be scanned")), warnings.join("\n"));
  } finally { globalThis.fetch = realFetch; }
});

test("the sites list shows the most recently used site first, sites never used last by name", () => {
  const overview = (name: string, lastActivityAt?: string) => ({ site: { ...seededSourceSites[0], id: name, name }, found: 0, files: 0, converted: 0, ready: 0, ...(lastActivityAt ? { lastActivityAt } : {}) });
  const sorted = [overview("b"), overview("old", "2026-12-01T00:00:00Z"), overview("a"), overview("new", "2026-12-20T00:00:00Z")].sort(bySiteActivity);
  assert.deepEqual(sorted.map(item => item.site.name), ["new", "old", "a", "b"]);
});

test("files shown in an embedded PDF viewer are listed, and pages saved by the older link reader are read again", async () => {
  // An exam page on monsu.vn: no <a> to the PDF, only a pdf.js viewer in an <iframe> (plus share buttons that wrap page addresses).
  const page = `<a href="https://twitter.com/share?url=https%3A%2F%2Fmonsu.vn%2Fgrade-5-itmc-2019%2F">Tweet</a>
    <iframe class="wonderplugin-pdf-iframe" src="https://monsu.vn/wp-content/plugins/wonderplugin-pdf-embed/pdfjslight/web/viewer.html?v=2&amp;externallinktarget=2&amp;file=https://monsu.vn/wp-content/uploads/2023/11/Grade-5_ITMC2019.pdf" width="100%"></iframe>
    <embed src="/files/answers.pdf" title="Answer key"><object data="https://docs.google.com/viewer?url=https%3A%2F%2Fcdn.example.org%2Fpaper.pdf&embedded=true"></object>
    <iframe src="https://www.youtube.com/embed/abc"></iframe>`;
  assert.deepEqual(extractLinks(page, "https://monsu.vn/grade-5-itmc-2019/"), [
    { href: "https://twitter.com/share?url=https%3A%2F%2Fmonsu.vn%2Fgrade-5-itmc-2019%2F", text: "Tweet" },
    { href: "https://monsu.vn/wp-content/uploads/2023/11/Grade-5_ITMC2019.pdf", text: "" },
    { href: "https://monsu.vn/files/answers.pdf", text: "Answer key" },
    { href: "https://cdn.example.org/paper.pdf", text: "" },
    { href: "https://www.youtube.com/embed/abc", text: "" },
  ]);
  const generic = { classification: "generic" as const, fileTypes: ["pdf"] };
  assert.deepEqual(findSiteFiles(page, "https://monsu.vn/grade-5-itmc-2019/", generic).map(file => [file.url, file.label, file.year]), [
    ["https://monsu.vn/wp-content/uploads/2023/11/Grade-5_ITMC2019.pdf", "Grade-5_ITMC2019.pdf", 2019],
    ["https://monsu.vn/files/answers.pdf", "Answer key", undefined],
    ["https://cdn.example.org/paper.pdf", "paper.pdf", undefined],
  ]);
  // A link whose own address wraps a file is listed by that file too.
  assert.deepEqual(extractLinks(`<a href="/viewer.html?file=%2Fuploads%2Fp.pdf">Xem</a>`, "https://x.org/a/"),
    [{ href: "https://x.org/viewer.html?file=%2Fuploads%2Fp.pdf", text: "Xem" }, { href: "https://x.org/uploads/p.pdf", text: "Xem" }]);

  const { openPageFetcher, pageCacheFolder } = await import("../src/features/source-sites/main/page-cache.js");
  const root = await tempRepository();
  const folder = pageCacheFolder(root, "embeds");
  await fs.mkdir(folder, { recursive: true });
  const { gzipSync } = await import("node:zlib");
  await fs.writeFile(path.join(folder, "old.json.gz"), gzipSync(JSON.stringify([])));
  await fs.writeFile(path.join(folder, "pages.json"), JSON.stringify({ pages: { "https://monsu.vn/grade-5-itmc-2019/": { fetchedAt: new Date().toISOString(), file: "old.json.gz" } } }));
  let fetched = 0;
  const first = await openPageFetcher(root, "embeds", { fetchPage: async () => { fetched += 1; return page; } });
  assert.equal((await first.read("https://monsu.vn/grade-5-itmc-2019/")).length, 5, "the page saved by the older reader is fetched again");
  await first.save();
  const second = await openPageFetcher(root, "embeds", { fetchPage: async () => { fetched += 1; return page; } });
  assert.equal((await second.read("https://monsu.vn/grade-5-itmc-2019/")).length, 5);
  assert.deepEqual([fetched, second.stats.reused], [1, 1], "and reused after that");
});

test("files shared as Google Drive links are listed under their download address and named by the download", async () => {
  const generic = { classification: "generic" as const, fileTypes: ["pdf"], indexSite: "itmc-vn" };
  const html = `
    <p>Kết quả Xếp hạng Khối lớp 2 : <a href="https://drive.google.com/file/d/12S7xdA48c3WGgbNm-Kvj0S75WAYzgqte/view?usp=share_link">TẠI ĐÂY</a></p>
    <a href="https://drive.google.com/file/d/12S7xdA48c3WGgbNm-Kvj0S75WAYzgqte/view?usp=sharing">(TẠI ĐÂY)</a>
    <a href="https://drive.google.com/open?id=1Omr7rNzDF7V-sjSfLgpYZawaS4AsSp8a">Sổ tay hướng dẫn dự thi ITMC 2022</a>
    <a href="https://drive.google.com/file/d/1EqHi28MhjiS8f-hyM71AXUlRmvkZXTh8/view">https://drive.google.com/file/d/1EqHi28MhjiS8f-hyM71AXUlRmvkZXTh8/view</a>
    <iframe src="https://drive.google.com/file/d/1_SrGEWdgJ7uAdwaUlGR_nRBmwDMD5CVT/preview"></iframe>
    <a href="https://drive.google.com/drive/folders/1pghhHVfo506RArg161sG29RKgtEUF0dZ?usp=sharing">Thư mục</a>
    <a href="https://docs.google.com/forms/d/e/1FAIpQLSfQ0NKtCv4YQuI009TgrgFF09F/viewform">Đăng ký</a>`;
  const files = findSiteFiles(html, "https://itmc.vn/2023/01/08/xep-hang/", generic);
  assert.deepEqual(files.map(file => [file.url, file.label, file.extension]), [
    ["https://drive.google.com/uc?export=download&id=12S7xdA48c3WGgbNm-Kvj0S75WAYzgqte", "Google Drive file 12S7xdA48c3WGgbNm-Kvj0S75WAYzgqte", ""],
    ["https://drive.google.com/uc?export=download&id=1Omr7rNzDF7V-sjSfLgpYZawaS4AsSp8a", "Sổ tay hướng dẫn dự thi ITMC 2022", ""],
    ["https://drive.google.com/uc?export=download&id=1EqHi28MhjiS8f-hyM71AXUlRmvkZXTh8", "Google Drive file 1EqHi28MhjiS8f-hyM71AXUlRmvkZXTh8", ""],
    ["https://drive.google.com/uc?export=download&id=1_SrGEWdgJ7uAdwaUlGR_nRBmwDMD5CVT", "Google Drive file 1_SrGEWdgJ7uAdwaUlGR_nRBmwDMD5CVT", ""],
  ], "one entry per Drive file, whatever link form; folders and forms are no files");
  assert.equal(files[1].year, 2022);
  assert.equal(googleDriveFileId("https://drive.google.com/uc?export=download&id=1Omr7rNzDF7V-sjSfLgpYZawaS4AsSp8a"), "1Omr7rNzDF7V-sjSfLgpYZawaS4AsSp8a");
  assert.equal(googleDriveFileId("https://drive.google.com/drive/folders/1pghhHVfo506RArg161sG29RKgtEUF0dZ"), undefined);
  assert.equal(googleDriveFileId("https://example.com/file/d/1pghhHVfo506RArg161sG29RKgtEUF0dZ/view"), undefined);
  assert.equal(archiveFileName(files[0], generic), "undated/other-itmc-vn-drive-12S7xdA48c3WGgbNm-Kvj0S75WAYzgqte");
  assert.equal(archiveFileName({ ...files[0], extension: "pdf" }, generic, "Xep hang khoi 2.pdf"), "undated/other-itmc-vn-Xep_hang_khoi_2.pdf");

  // A Drive file downloads under the name Drive gives it; a sign-in page in its place is refused, not stored.
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "itmc.vn", url: "https://itmc.vn/a/", fileTypes: ["pdf"], folder: "itmc-vn", classification: "generic" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(html, { headers: { "content-type": "text/html" } });
  const warnings: string[] = [];
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async (text: string) => { warnings.push(text); } };
  try { await rescanSourceSites(root, [site.id], progress); } finally { globalThis.fetch = realFetch; }
  const [shared, privateFile] = [files[0].url, files[1].url];
  const totals = await downloadSourceSiteFiles(root, site.id, [shared, privateFile], progress, async (url) => url === shared
    ? new Response(new Uint8Array(Buffer.from("%PDF-1.7 " + "x".repeat(300))), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="Xep hang khoi 2.pdf"` } })
    : new Response("<!DOCTYPE html><title>Sign in</title>", { headers: { "content-type": "text/html" } }), { delayMs: 0, backoffMs: 0, maxRefusals: 3 });
  assert.deepEqual(totals, { downloaded: 1, duplicates: 0, failed: 1 });
  assert.deepEqual((await readArchiveIndex(root, "itmc-vn")).map(entry => entry.file), ["undated/other-itmc-vn-Xep_hang_khoi_2.pdf"]);
  assert.ok(warnings.some(text => /Google Drive sent a web page/.test(text)));
});

test("a Drive file named in Vietnamese downloads under that name, and a header problem fails only that file", async () => {
  // Raw UTF-8, as Drive sends it (Electron's fetch threw on this one), percent-encoded RFC 5987, and UTF-8 read as Latin-1.
  assert.equal(dispositionName(`attachment; filename="Đề thi ITMC khối 2.pdf"; filename*=UTF-8''%C4%90%E1%BB%81%20thi%20ITMC%20kh%E1%BB%91i%202.pdf`), "Đề thi ITMC khối 2.pdf");
  assert.equal(dispositionName(`attachment; filename="Tổng hợp đề.pdf"`), "Tổng hợp đề.pdf");
  assert.equal(dispositionName(`attachment; filename="${Buffer.from("Tổng hợp đề.pdf", "utf8").toString("latin1")}"`), "Tổng hợp đề.pdf");
  assert.equal(dispositionName(`attachment; filename*=iso-8859-1'en'r%E9sum%E9.pdf`), "résumé.pdf");
  assert.equal(dispositionName(`inline`), undefined);
  const generic = { classification: "generic" as const, indexSite: "itmc-vn" };
  const file = { url: "https://drive.google.com/uc?export=download&id=1djnYg2uVW-6JsBbSuJDEG_53OswMtEVn", label: "x", extension: "pdf" } as FoundSourceFile;
  assert.equal(archiveFileName(file, generic, "Tổng hợp đề ITMC khối 2.pdf"), "undated/other-itmc-vn-Tong_hop_de_ITMC_khoi_2.pdf");

  const html = ["1djnYg2uVW-6JsBbSuJDEG_53OswMtEVn", "1o-Vklq_KYNI37w8XRma30JovZ1vkz3-u", "1EUtjw6E4512182D1ovqcugEOQyM7ECtn"]
    .map(id => `<a href="https://drive.google.com/file/d/${id}/view">TẠI ĐÂY</a>`).join("\n");
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "itmc.vn", url: "https://itmc.vn/a/", fileTypes: ["pdf"], folder: "itmc-vn", classification: "generic" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(html, { headers: { "content-type": "text/html" } });
  const warnings: string[] = [];
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async (text: string) => { warnings.push(text); } };
  try { await rescanSourceSites(root, [site.id], progress); } finally { globalThis.fetch = realFetch; }
  const urls = (await readScanResult(root, site.id))!.files.map(found => found.url);
  assert.equal(urls.length, 3);
  // A fetch Response cannot even hold these headers; the download's own response keeps them as plain strings.
  const pdf = (name: string, disposition: string): DownloadResponse => {
    const body = new Response(new Uint8Array(Buffer.from(`%PDF-1.7 ${name} ` + "x".repeat(300))));
    return { status: 200, ok: true, headers: rawHeaders({ "Content-Type": "application/pdf", "Content-Disposition": disposition }), body: body.body, arrayBuffer: () => body.arrayBuffer() };
  };
  const totals = await downloadSourceSiteFiles(root, site.id, urls, progress, async (url) => {
    if (url === urls[0]) return pdf("a", `attachment; filename="Tổng hợp đề ITMC khối 2.pdf"`);
    if (url === urls[1]) throw new Error(`${url}: Cannot convert argument to a ByteString because the character at index 23 has a value of 7893 which is greater than 255.`);
    return pdf("c", `attachment; filename="De 3.pdf"; filename*=UTF-8''%C4%90%E1%BB%81%203.pdf`);
  }, { delayMs: 0, backoffMs: 0, maxRefusals: 3 });
  assert.deepEqual(totals, { downloaded: 2, duplicates: 0, failed: 1 });
  assert.deepEqual((await readArchiveIndex(root, "itmc-vn")).map(entry => entry.file).sort(),
    ["undated/other-itmc-vn-De_3.pdf", "undated/other-itmc-vn-Tong_hop_de_ITMC_khoi_2.pdf"]);
  assert.ok(warnings.some(text => text.includes(urls[1]) && /ByteString/.test(text)), "the failed file is logged and the job moves on");
});

test("downloads three files at a time, and one at a time once the site refuses one", async () => {
  const run = async (refuse: boolean) => {
    const root = await tempRepository();
    const site = await createSourceSite(root, { name: "many.org", url: "https://many.org/", fileTypes: ["pdf"], folder: "many", classification: "generic" });
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(Array.from({ length: 9 }, (_, n) => `<a href="/p-${n}.pdf">Paper ${n}</a>`).join("\n"), { headers: { "content-type": "text/html" } });
    const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
    try { await rescanSourceSites(root, [site.id], progress); } finally { globalThis.fetch = realFetch; }
    const urls = (await readScanResult(root, site.id))!.files.map(found => found.url);
    let running = 0, asked = 0;
    const atOnce: number[] = [];
    const totals = await downloadSourceSiteFiles(root, site.id, urls, progress, async (url) => {
      asked += 1; running += 1; atOnce.push(running);
      const first = asked === 1;
      await new Promise(resolve => setTimeout(resolve, 20));
      running -= 1;
      if (refuse && first) throw new Error(`${url}: HTTP 429`);
      return new Response(Buffer.from(`%PDF-1.7 ${url} ${"x".repeat(300)}`), { headers: { "content-type": "application/pdf" } });
    }, { parallel: 3, delayMs: 0, backoffMs: 0, maxRefusals: 3 });
    assert.deepEqual(totals, { downloaded: 9, duplicates: 0, failed: 0 });
    assert.equal((await readArchiveIndex(root, "many")).length, 9, "every file is in the index");
    return atOnce;
  };
  assert.equal(Math.max(...await run(false)), 3);
  assert.deepEqual((await run(true)).slice(-4), [1, 1, 1, 1]);
});

test("a file whose link is gone (404) is left out of later downloads and counts; other failures are tried again", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { name: "gone.org", url: "https://gone.org/", fileTypes: ["pdf"], folder: "gone", classification: "generic" });
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(`<a href="/dead.pdf">A</a><a href="/busy.pdf">B</a>`, { headers: { "content-type": "text/html" } });
  const urls = ["https://gone.org/dead.pdf", "https://gone.org/busy.pdf"];
  const asked: string[] = [];
  const download = () => downloadSourceSiteFiles(root, site.id, urls, progress, async (url) => {
    asked.push(url);
    throw new Error(`${url}: HTTP ${url === urls[0] ? 404 : 500}`);
  }, { delayMs: 0, backoffMs: 0, maxRefusals: 3 });
  try {
    await rescanSourceSites(root, [site.id], progress);
    await download();
    assert.equal((await readSourceSites(root)).find(item => item.id === site.id)?.lastScan?.notDownloaded, 1);
    await download();
    assert.deepEqual([...asked].sort(), [urls[1], urls[1], urls[0]], "only the server error is tried again");
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 2, notDownloaded: 1 }, "a new scan keeps the mark");
    await setDeadLink(root, urls[0]);
    await download();
    assert.equal(asked.filter(url => url === urls[0]).length, 2, "a retry by hand asks again");
  } finally { globalThis.fetch = realFetch; }
});

test("searches every site's files: one row per URL, case and accents ignored, every word must match", async () => {
  const { buildSourceFileSearchIndex, searchSourceFiles, foldSearchText } = await import("../src/features/source-sites/domain/source-file-search.js");
  const { downloadFailures } = await import("../src/features/source-sites/main/source-file-search-index.js");
  assert.equal(foldSearchText("Đề thi SEAMO Toán"), "de thi seamo toan");
  const sites = [
    { id: "seamo-vn", name: "SEAMO Việt Nam", indexSite: "seamo-vn" },
    { id: "toan-tieu-hoc", name: "Toán tiểu học", indexSite: "toan-tieu-hoc" },
    { id: "seamo-papers", name: "SEAMO papers", indexSite: "seamo-papers", kind: "folder" as const, folder: "seamo-local" },
  ];
  const scans = new Map<string, FoundSourceFile[]>([
    ["seamo-vn", [
      { url: "https://seamo.vn/files/SEAMO_2023_Paper_A.pdf", label: "Đề thi SEAMO 2023 Paper A", extension: "pdf", year: 2023 },
      { url: "https://seamo.vn/files/de-thi-seamo-2022-B.pdf", label: "Đề thi SEAMO 2022 – Bảng B", extension: "pdf", year: 2022 },
      { url: "https://seamo.vn/files/broken.pdf", label: "SEAMO lỗi", extension: "pdf" },
    ]],
    // Another site lists the stored file under an alias: it joins the stored row.
    ["toan-tieu-hoc", [{ url: "https://mirror.org/seamo-a-2023.pdf", label: "SEAMO A", extension: "pdf" }, { url: "https://x.org/Kangaroo.pdf", label: "Kangaroo 2020", extension: "pdf" }]],
  ]);
  const stored = [{
    folder: "seamo", path: "sources/seamo/2023/other-seamo-vn-SEAMO_2023_Paper_A.pdf",
    entry: { site: "seamo-vn", url: "https://seamo.vn/files/SEAMO_2023_Paper_A.pdf", aliases: ["https://mirror.org/seamo-a-2023.pdf"], file: "2023/other-seamo-vn-SEAMO_2023_Paper_A.pdf", bytes: 10, year: 2023 },
  }, { folder: "seamo", path: null, entry: { site: "seamo-vn", url: "https://seamo.vn/gone.pdf", file: "gone.pdf", bytes: 1 } },
  // A local folder's PDF has no URL and an index site of its own: it belongs to the folder source.
  { folder: "seamo-local", path: "sources/seamo-local/2024/paper-a-1.pdf", entry: { site: "getgo-v3-backup", url: "", file: "2024/paper-a-1.pdf", bytes: 5, year: 2024, label: "PAPER A 2024" } }];
  const failures = downloadFailures([
    { createdAt: "2026-12-01T00:00:00Z", download: { siteId: "seamo-vn", urls: [] }, report: { steps: [{ id: "https://seamo.vn/files/broken.pdf", status: "failed", details: ["HTTP 404"] }] } },
    { createdAt: "2026-12-02T00:00:00Z", download: { siteId: "seamo-vn", urls: [] }, report: { steps: [{ id: "https://seamo.vn/files/de-thi-seamo-2022-B.pdf", status: "completed", details: [] }] } },
    { createdAt: "2026-11-01T00:00:00Z", download: { siteId: "seamo-vn", urls: [] }, report: { steps: [{ id: "https://seamo.vn/files/de-thi-seamo-2022-B.pdf", status: "failed", details: ["old"] }] } },
  ] as never);
  const index = buildSourceFileSearchIndex({ sites, scans, stored, failures });
  const local = index.find(item => !item.url)!;
  assert.deepEqual([local.key, local.status, local.sites.map(site => site.id)], ["sources/seamo-local/2024/paper-a-1.pdf", "downloaded", ["seamo-papers"]]);
  assert.equal(index.length, 5, "the stored file, its alias and its scan entry are one row; a file missing on disk is left out");
  const stored2023 = index.find(item => item.url === "https://seamo.vn/files/SEAMO_2023_Paper_A.pdf")!;
  assert.deepEqual([stored2023.status, stored2023.path, stored2023.label, stored2023.sites.map(site => site.id)],
    ["downloaded", "seamo/2023/other-seamo-vn-SEAMO_2023_Paper_A.pdf", "Đề thi SEAMO 2023 Paper A", ["seamo-vn", "toan-tieu-hoc"]]);
  assert.deepEqual(Object.fromEntries(index.filter(item => item.url).map(item => [item.url, item.status])), {
    "https://seamo.vn/files/SEAMO_2023_Paper_A.pdf": "downloaded", "https://seamo.vn/files/de-thi-seamo-2022-B.pdf": "found",
    "https://seamo.vn/files/broken.pdf": "failed", "https://x.org/Kangaroo.pdf": "found",
  });
  const urls = (query: string) => searchSourceFiles(index, query).map(item => item.url);
  assert.equal(urls("seamo").length, 4);
  assert.deepEqual(urls("SEAMO"), urls("seamo"));
  assert.deepEqual(urls("de thi bang b"), ["https://seamo.vn/files/de-thi-seamo-2022-B.pdf"], "accents and đ are ignored");
  assert.deepEqual(urls("Đề   2023"), ["https://seamo.vn/files/SEAMO_2023_Paper_A.pdf"], "every word must match");
  assert.deepEqual(urls("toan tieu hoc kangaroo"), ["https://x.org/Kangaroo.pdf"], "site names are searched too");
  assert.deepEqual(urls("other-seamo-vn"), ["https://seamo.vn/files/SEAMO_2023_Paper_A.pdf"], "the saved path is searched");
  assert.deepEqual(urls("   "), []);
});

test("reads contest, year and level from a file's name, label, URL and path, for every site", async () => {
  const { sourceFileFacts, fillSourceFileFacts } = await import("../src/features/source-sites/domain/source-file-facts.js");
  assert.deepEqual(sourceFileFacts(["Seamo_X_2023_Paper_B.pdf"]), { contest: "SEAMO", year: 2023, level: "paper-b" });
  assert.deepEqual(sourceFileFacts(["SEAMO_PAPER_B_2023watermarked_(3).pdf", "codemath-vn/2023/other-codemath-vn-2-SEAMO_PAPER_B_2023watermarked_(3).pdf"]),
    { contest: "SEAMO", year: 2023, level: "paper-b" });
  assert.deepEqual(sourceFileFacts(["Đề thi ITMC lớp 5 2019"]), { contest: "ITMC", year: 2019, level: "grade-5" });
  assert.deepEqual(sourceFileFacts(["Đề-ôn-luyện-HKIMO-Vòng-CKQG-Khối-5.pdf"]), { contest: "HKIMO", level: "grade-5" });
  assert.deepEqual(sourceFileFacts(["Luyện tập ôn thi ITMC khối 3-4 đề 1-2"]), { contest: "ITMC", level: "grade-3-4" });
  assert.deepEqual(sourceFileFacts(["Đề thi SEAMO 2022 – Bảng B"]), { contest: "SEAMO", year: 2022, level: "paper-b" });
  assert.deepEqual(sourceFileFacts(["Kangaroo 2019 Benjamin.pdf"]), { contest: "IKMC", year: 2019, level: "benjamin" });
  assert.deepEqual(sourceFileFacts(["IKMC Class 3-4 2021"]), { contest: "IKMC", year: 2021, level: "ecolier" }, "Kangaroo levels for Kangaroo contests");
  assert.deepEqual(sourceFileFacts(["BENJAMIN IKSC Class 5-6 PAPER"]), { contest: "IKSC", level: "benjamin" });
  assert.deepEqual(sourceFileFacts(["2025_Känguru_Kadett.pdf"]), { contest: "IKMC", year: 2025, level: "cadet" });
  assert.deepEqual(sourceFileFacts(["SASMO 2018 Secondary 1"]), { contest: "SASMO", year: 2018, level: "grade-7" });
  assert.deepEqual(sourceFileFacts(["AMC 8 2020 Problems"]), { contest: "AMC 8", year: 2020 });
  assert.deepEqual(sourceFileFacts(["TIMO Level 3 heat round"]), { contest: "TIMO", level: "level-3" });
  assert.deepEqual(sourceFileFacts(["Tính nhanh phân số", "https://mathx.vn/uploads/files/1.pdf"]), {}, "a file that names nothing");
  assert.deepEqual(sourceFileFacts(["2._So_tay_thi_2022.pdf"], ["itmc.vn", "itmc-vn"]), { contest: "ITMC", year: 2022 }, "a site given to one contest");
  assert.deepEqual(sourceFileFacts(["SASMO 2019 Grade 4"], ["itmc.vn"]), { contest: "SASMO", year: 2019, level: "grade-4" }, "the file wins over the site");
  const item = { contest: "SEAMO", year: 2016, level: "paper-c", label: "Paper B 2023 SASMO" };
  assert.deepEqual(fillSourceFileFacts(item, [item.label]), { contest: "SEAMO", year: 2016, level: "paper-c", label: "Paper B 2023 SASMO" }, "values already set are kept");
  assert.deepEqual(fillSourceFileFacts({ contest: "IKSC" } as { contest?: string; year?: number; level?: string }, ["Class 5-6 2022"]), { contest: "IKSC", year: 2022, level: "benjamin" });
});

test("SEAMO papers named by their letter alone, or with the year run into it, get their paper level", async () => {
  const { sourceFileFacts } = await import("../src/features/source-sites/domain/source-file-facts.js");
  assert.deepEqual(sourceFileFacts(["Đề_SEAMO_A_2023.pdf"]), { contest: "SEAMO", year: 2023, level: "paper-a" });
  assert.deepEqual(sourceFileFacts(["SEAMO_X_PAPER_A2020.pdf"]), { contest: "SEAMO", year: 2020, level: "paper-a" });
  assert.deepEqual(sourceFileFacts(["Tong-hop-de-thi-Seamo-B.pdf"]), { contest: "SEAMO", level: "paper-b" });
  assert.deepEqual(sourceFileFacts(["Seamo_UM_2.pdf"]), { contest: "SEAMO" });
  assert.deepEqual(sourceFileFacts(["Grade-7_ITMC2019.pdf"]), { contest: "ITMC", year: 2019, level: "grade-7" }, "a year run into the contest name");
  assert.deepEqual(sourceFileFacts(["AMO_2020_MOCK_TEST_2_-_GRADE_4.pdf"]), { contest: "AMO", year: 2020, level: "grade-4" });
});

test("a scan opens no sign-in, sign-up or download links as pages, and lists the file a download link holds", () => {
  const home = "https://mathx.vn/";
  const file = "https://mathx.vn/uploads/tai-lieu/2026/12/de-kangaroo-lop-5-6-nam-2024-v3-c5a00.pdf";
  const links = extractLinks(`<a href="/dang-nhap.html?return=/tai-lieu.html">Đăng nhập</a><a href="/dang-ky.html">Đăng ký</a>
    <a href="/dang-ky-nhan-tu-van.html?return=/a.html">Tư vấn</a><a href="/download.html?id=10061&amp;url=${file}">Tài liệu</a>
    <a href="/tin-tuc/dang-ky-thi-ikmc.html">Đăng ký thi IKMC</a>`, home);
  assert.deepEqual(sameSitePages(links, home).map(page => page.url), ["https://mathx.vn/tin-tuc/dang-ky-thi-ikmc.html"]);
  assert.deepEqual(findSiteFiles(links, home, { fileTypes: ["pdf"], classification: "generic" }).map(found => found.url), [file]);
});

test("a scan has no page limit, but leaves endless filter combinations that lead to nothing new", async () => {
  const root = await tempRepository();
  const site = await createSourceSite(root, { url: "https://endless.vn/", crawlDepth: 10, classification: "generic" });
  const realFetch = globalThis.fetch;
  let filters = 0, articles = 0;
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    let body = "";
    if (url.pathname === "/") body = Array.from({ length: 5200 }, (_, n) => `<a href="/bai/${n}">Bài ${n}</a>`).join("") + `<a href="/list?a=0&b=0">Lọc</a>`;
    else if (url.pathname === "/list") { filters += 1; body = Array.from({ length: 40 }, (_, n) => `<a href="/list?a=${filters}&b=${n}">Lọc</a>`).join(""); }
    else { articles += 1; if (url.pathname === "/bai/5199") body = `<a href="/files/last.pdf">Đề cuối</a>`; }
    return new Response(body || "<p></p>", { headers: { "content-type": "text/html" } });
  };
  const progress = { checkpoint: async () => {}, setTotal: async () => {}, report: async () => {}, advance: async () => {}, warn: async () => {} };
  try { assert.equal((await rescanSourceSites(root, [site.id], progress)).found, 1); }
  finally { globalThis.fetch = realFetch; }
  assert.equal(articles, 5200, "every article is read");
  assert.ok(filters <= 202, `${filters} filter pages were read`);
});

test("a page that only differs in where it returns to is one page", () => {
  assert.deepEqual(sameSitePages([{ href: "https://a.vn/tt.html?return=/x.html", text: "" }, { href: "https://a.vn/tt.html?return=/y.html", text: "" }, { href: "https://a.vn/list?next=2", text: "" }], "https://a.vn/").map(page => page.url),
    ["https://a.vn/tt.html", "https://a.vn/list?next=2"]);
});
