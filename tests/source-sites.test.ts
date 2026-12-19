import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { extractLinks } from "../src/features/source-pdf-sync/domain/source-pdf-sync.js";
import {
  archiveFileName, archiveFolderFor, findRenderedSiteFiles, findSiteFiles, followLinks, looksLikeKangaroo, parseSourceSiteInput, sameSitePages, seededSourceSites,
} from "../src/features/source-sites/domain/source-sites.js";
import {
  createSourceSite, deleteSourceSite, readArchiveIndex, readScanResult, readSourceSites, updateSourceSite, writeArchiveIndex,
} from "../src/features/source-sites/main/source-sites-repository.js";
import { downloadSourceSiteFiles, rescanSourceSites } from "../src/features/source-sites/main/source-site-scan.js";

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
    assert.deepEqual(requested, ["https://demo.org/papers"]);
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
    if (url.endsWith("/papers")) return new Response(`<a href="/p-2020.pdf">2020 paper</a>`, { headers: { "content-type": "text/html" } });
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
  try {
    assert.deepEqual(await rescanSourceSites(root, [site.id], progress), { found: 2, notDownloaded: 2 }, "two clicks deep, not three");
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
    assert.deepEqual(rendered, ["https://kangaroo.example/papers"]);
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
