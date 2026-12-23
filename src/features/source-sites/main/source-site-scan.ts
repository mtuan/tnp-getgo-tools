import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { HtmlLink } from "../../source-pdf-sync/domain/source-pdf-sync.js";
import type { SourcePdfSyncProgress } from "../../source-pdf-sync/main/source-pdf-sync-service.js";
import { openPageFetcher, type PageFetcher } from "./page-cache.js";
import {
  archiveFileName, archiveFolderFor, fileExtension, googleDriveFileId, findRenderedSiteFiles, defaultCrawlDepth, findSiteFiles, followLinks, looksLikeKangaroo, maxFruitlessVariations, normalizePageUrl, sameSitePages, type FoundSourceFile, type SourceArchiveIndexEntry, type SourceSite, type SourceSiteScanSummary,
} from "../domain/source-sites.js";
import { fileSha256 } from "./file-hash.js";
import type { DownloadFetch, RenderPageLinks } from "./browser-page-links.js";
import { dispositionName, type DownloadResponse } from "./download-response.js";
import {
  indexedFile, readArchiveIndex, readDeadLinks, readScanResult, readSourceSites, recordSourceSiteScan, resolveSourceSiteClassification, serialized, setDeadLink, writeArchiveIndex, writeScanResult,
} from "./source-sites-repository.js";

/** Pages opened below the start page in one scan, so a broad follow pattern cannot crawl a whole site. */
const maxFollowedPages = 300;

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Rejects HTML error and login pages saved under a file URL. */
/**
 * The type of a downloaded file, from its bytes first, then its name or link, then the server's content type.
 * Downloads are stored whatever they are; only conversion needs a PDF.
 */
export function downloadedFileType(data: Uint8Array, named: string, contentType: string): string {
  const head = Buffer.from(data.subarray(0, 8)).toString("latin1");
  if (head.startsWith("%PDF-")) return "pdf";
  if (head.startsWith("\xFF\xD8\xFF")) return "jpg";
  if (head.startsWith("\x89PNG")) return "png";
  if (head.startsWith("GIF8")) return "gif";
  if (head.startsWith("PK")) return ["docx", "xlsx", "pptx", "odt"].includes(named) ? named : "zip";
  if (head.startsWith("\xD0\xCF\x11\xE0")) return ["doc", "xls", "ppt"].includes(named) ? named : "doc";
  if (/^\s*<(!doctype|html)/i.test(head) || /text\/html/i.test(contentType)) return "html";
  if (named) return named;
  const byType: Record<string, string> = { "application/json": "json", "text/plain": "txt", "image/webp": "webp" };
  return byType[contentType.split(";")[0].trim().toLowerCase()] ?? "bin";
}

/** Told about each page's files as a scan reads it, so the site page can list them before the scan ends. */
type OnFound = (files: FoundSourceFile[]) => void;

/** Pages read at the same time while following a site's own links. */
const crawlConcurrency = 2;

/** The files on each of the given pages, read as HTML. A page that cannot be read is logged and skipped. */
async function readLinkedPages(site: SourceSite, pages: Array<{ url: string; year?: number }>, fetcher: PageFetcher, progress: SourcePdfSyncProgress, onFound?: OnFound): Promise<FoundSourceFile[]> {
  const files: FoundSourceFile[] = [];
  for (const [position, page] of pages.entries()) {
    await progress.checkpoint();
    if (position && position % 20 === 0) await progress.report(`${site.name}: ${position} of ${pages.length} linked pages read, ${files.length} files listed`);
    try {
      const found = findSiteFiles(await fetcher.read(page.url), page.url, site, page.year);
      files.push(...found);
      onFound?.(found);
    }
    catch (cause) { await progress.warn(`${site.name}: ${page.url} could not be read: ${message(cause)}`); }
  }
  return files;
}

/**
 * Follows a site's own links breadth first, up to the site's crawl depth (clicks from the start page), reading a few
 * pages at a time, and lists the files on every page read. `read` holds every page already read in this scan, so no
 * page is read twice. There is no page limit; an address whose "?…" variations keep leading to nothing new is left
 * after `maxFruitlessVariations` of them, so endless filter or calendar links cannot keep a scan going.
 */
async function crawlSameSite(site: SourceSite, startLinks: Array<{ href: string; text: string }>, read: Set<string>, fetcher: PageFetcher, progress: SourcePdfSyncProgress, onFound?: OnFound): Promise<FoundSourceFile[]> {
  const sameSiteDepth = site.crawlDepth ?? defaultCrawlDepth;
  const files: FoundSourceFile[] = [];
  let frontier = sameSitePages(startLinks, site.url);
  /** An address without its "?…" part. */
  const addressOf = (url: string) => url.replace(/[?#].*$/, "");
  /** Files and addresses seen so far, and per address and set of settings how many variations in a row led to none that is new. */
  const seen = new Set<string>(startLinks.map(link => addressOf(link.href)));
  const fruitless = new Map<string, number>();
  const isVariation = (url: string) => new URL(url).searchParams.size > 1;
  const variationOf = (url: string) => `${addressOf(url)}?${[...new Set(new URL(url).searchParams.keys())].sort().join("&")}`;
  const isExhausted = (url: string) => isVariation(url) && (fruitless.get(variationOf(url)) ?? 0) >= maxFruitlessVariations;
  let left = 0;
  for (let depth = 1; depth <= sameSiteDepth && frontier.length; depth += 1) {
    const pages = frontier.filter(page => !read.has(page.url));
    if (!pages.length) break;
    for (const page of pages) read.add(page.url);
    await progress.report(`${site.name}: reading ${pages.length} pages ${depth} ${depth === 1 ? "click" : "clicks"} from the start page`);
    const next = new Map<string, { href: string; text: string }>();
    let done = 0;
    const queue = [...pages];
    await Promise.all(Array.from({ length: crawlConcurrency }, async () => {
      for (let page = queue.shift(); page; page = queue.shift()) {
        await progress.checkpoint();
        if (isExhausted(page.url)) { left += 1; continue; }
        try {
          const links = await fetcher.read(page.url);
          const found = findSiteFiles(links, page.url, site, page.year);
          files.push(...found);
          onFound?.(found);
          const before = seen.size;
          for (const file of found) seen.add(file.url);
          for (const link of sameSitePages(links, site.url)) seen.add(addressOf(link.url));
          if (isVariation(page.url)) fruitless.set(variationOf(page.url), seen.size > before ? 0 : (fruitless.get(variationOf(page.url)) ?? 0) + 1);
          if (depth < sameSiteDepth) for (const link of links) if (!next.has(link.href)) next.set(link.href, link);
        } catch (cause) { await progress.warn(`${site.name}: ${page.url} could not be read: ${message(cause)}`); }
        done += 1;
        if (done % 25 === 0) await progress.report(`${site.name}: ${done} of ${pages.length} pages read, ${files.length} files listed`);
      }
    }));
    frontier = sameSitePages([...next.values()], site.url);
  }
  if (left) await progress.report(`${site.name}: ${left} variations of list pages not opened, because the ones before them led to nothing new`);
  return files;
}

const unique = (files: FoundSourceFile[]) => [...new Map(files.map(file => [file.url, file])).values()];
/** Files of a site that does not hold Kangaroo papers: the levels read as Kangaroo ones are dropped. */
const withoutLevels = (files: FoundSourceFile[]): FoundSourceFile[] => files.map(({ level: _level, answersFor: _answersFor, ...file }) => file);

/**
 * Every file one start page links to, plus those on the pages below it. A site with a follow pattern opens the
 * pages it matches, one level down; one without follows its own same-site links (up to the crawl depth) when the
 * start page lists no files. Unless the site is set to HTML only, a start page that lists no files (or cannot be
 * read as HTML) is opened in a browser too. `site.url` is the start page; `read` is shared by all start pages.
 */
async function findFilesFrom(site: SourceSite, read: Set<string>, fetcher: PageFetcher, progress: SourcePdfSyncProgress, renderPage?: RenderPageLinks, onFound?: OnFound): Promise<FoundSourceFile[]> {
  await progress.report(`${site.name}: reading ${site.url}`);
  let files: FoundSourceFile[] = [];
  read.add(normalizePageUrl(site.url));
  const follow = async (pages: Array<{ url: string; year?: number }>) => {
    const fresh = pages.filter(page => !read.has(page.url));
    for (const page of fresh) read.add(page.url);
    if (!fresh.length) return;
    await progress.report(`${site.name}: reading ${fresh.length} linked pages`);
    files.push(...await readLinkedPages(site, fresh, fetcher, progress, onFound));
  };
  if (site.render !== "browser") {
    let start: HtmlLink[] | undefined;
    try { start = await fetcher.read(site.url, true); }
    catch (cause) {
      if (site.render === "html" || !renderPage) throw cause;
      await progress.warn(`${site.name}: ${site.url} could not be read as HTML (${message(cause)}); opening it in a browser.`);
    }
    if (start !== undefined) {
      files = findSiteFiles(start, site.url, site);
      onFound?.(files);
      if (site.followPattern) await follow(followLinks(start, site.url, site.followPattern).slice(0, maxFollowedPages));
      else if (!files.length) files.push(...await crawlSameSite(site, start, read, fetcher, progress, onFound));
    }
  }
  if (!files.length && site.render !== "html") {
    if (!renderPage) {
      if (site.render === "browser") throw new Error("This site needs a browser window to read, which is only available inside GetGo Tools.");
    } else {
      if (site.render !== "browser") await progress.report(`${site.name}: no files in the page's HTML; opening it in a browser`);
      const links = await renderPage(site.url, site.revealClick);
      files = findRenderedSiteFiles(links, site);
      onFound?.(files);
      if (!files.length && !site.followPattern) files.push(...await crawlSameSite(site, links, read, fetcher, progress, onFound));
    }
  }
  return files;
}

/**
 * The pages a scan starts from: the site's start page and, when that is a page inside the site, the site's home
 * page too (e.g. https://monsu.vn/chuyen-muc/tai-lieu/thi-itmc/ and https://monsu.vn/).
 */
export function scanStartPages(url: string): string[] {
  const start = normalizePageUrl(url);
  const home = normalizePageUrl(new URL("/", start).href);
  return home === start ? [url] : [url, home];
}

/**
 * Every file found from each start page (see `scanStartPages`), without duplicates. The start pages share one
 * set of pages read, so no page is read twice. A start page that fails is warned about while another one works.
 */
async function findFiles(site: SourceSite, fetcher: PageFetcher, progress: SourcePdfSyncProgress, renderPage?: RenderPageLinks, onFound?: OnFound): Promise<FoundSourceFile[]> {
  const starts = scanStartPages(site.url);
  const read = new Set<string>();
  const files: FoundSourceFile[] = [];
  const failures: unknown[] = [];
  for (const url of starts) {
    if (read.has(normalizePageUrl(url))) continue;
    try { files.push(...await findFilesFrom({ ...site, url }, read, fetcher, progress, renderPage, onFound)); }
    catch (cause) {
      if (/cancelled/.test(message(cause))) throw cause;
      failures.push(cause);
      if (starts.length > 1) await progress.warn(`${site.name}: ${url} could not be scanned: ${message(cause)}`);
    }
  }
  if (failures.length === starts.length) throw failures[0];
  const found = unique(files);
  await progress.report(`${site.name}: ${Math.max(0, read.size - starts.length)} linked pages read (${fetcher.stats.reused} reused from the last scan), ${found.length} files listed`);
  return found;
}

/** The SHA-256 of every indexed file, computing and storing the ones the index does not have yet. */
async function knownHashes(root: string, folder: string, index: SourceArchiveIndexEntry[]): Promise<Map<string, SourceArchiveIndexEntry>> {
  const hashes = new Map<string, SourceArchiveIndexEntry>();
  for (const entry of index) {
    const file = await indexedFile(root, folder, entry);
    if (!file) continue;
    entry.sha256 ??= await fileSha256(path.join(root, file));
    hashes.set(entry.sha256, entry);
  }
  return hashes;
}

/** URLs already stored (as a file or an alias) in any folder the site's files go to. */
async function storedUrls(root: string, site: SourceSite, files: FoundSourceFile[]): Promise<Set<string>> {
  const stored = new Set<string>();
  for (const folder of new Set([site.folder, ...files.map(file => archiveFolderFor(file, site))]))
    for (const entry of await readArchiveIndex(root, folder))
      if (await indexedFile(root, folder, entry)) for (const url of [entry.url, ...entry.aliases ?? []]) stored.add(url);
  return stored;
}

/** Phase 1: lists a site's files and keeps the list for the site page. Nothing is downloaded. */
async function scanSite(root: string, site: SourceSite, progress: SourcePdfSyncProgress, renderPage?: RenderPageLinks): Promise<SourceSiteScanSummary> {
  let found: FoundSourceFile[];
  const fetcher = await openPageFetcher(root, site.id, {
    onBusy: (url, waitMs) => progress.warn(`${site.name} is asking Tools to slow down (${url}); waiting ${Math.round(waitMs / 1000)}s.`),
  });
  // While the scan runs, the files found so far are saved with the last scan's each time it reports progress, so the
  // site page lists them. The finished scan replaces the list.
  const previous = (await readScanResult(root, site.id))?.files ?? [];
  const soFar: FoundSourceFile[] = [];
  let unsaved = false;
  const onFound: OnFound = files => { if (files.length) { soFar.push(...files); unsaved = true; } };
  const scanning: SourcePdfSyncProgress = { ...progress, report: async label => {
    if (unsaved) {
      unsaved = false;
      const files = site.classification || looksLikeKangaroo(soFar, site) ? soFar : withoutLevels(soFar);
      await serialized(() => writeScanResult(root, { siteId: site.id, scannedAt: new Date().toISOString(), files: unique([...previous, ...files]) }));
    }
    await progress.report(label);
  } };
  try {
    if (site.classification) found = await findFiles(site, fetcher, scanning, renderPage, onFound);
    else {
      // The first scan decides how the site's files are named: read them as Kangaroo papers, then keep that only
      // when they look like Kangaroo papers.
      found = await findFiles({ ...site, classification: "kangaroo" }, fetcher, scanning, renderPage, onFound);
      const kangaroo = looksLikeKangaroo(found, site);
      if (!kangaroo) found = withoutLevels(found);
      site = await resolveSourceSiteClassification(root, site.id, kangaroo ? "kangaroo" : "generic");
      await progress.report(`${site.name}: ${kangaroo ? "Kangaroo papers, stored in sources/ikmc" : `stored in sources/${site.folder}`}`);
    }
  } finally { await fetcher.save(); }
  const at = new Date().toISOString();
  await writeScanResult(root, { siteId: site.id, scannedAt: at, files: found });
  const stored = await serialized(() => storedUrls(root, site, found));
  const dead = await readDeadLinks(root);
  const notDownloaded = found.filter(file => !stored.has(file.url) && !dead[file.url]).length;
  await progress.report(`${site.name}: ${found.length} files listed, ${notDownloaded} not downloaded yet`);
  return { at, found: found.length, notDownloaded };
}

/**
 * Phase 2: downloads the chosen files of a site's last scan. A file whose URL (or an alias URL) is already
 * stored is skipped, and a download whose bytes match a stored file is recorded as an alias instead of a
 * second copy. No existing file is overwritten.
 */
const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Reads a response body, reporting the bytes received (and the size the server announced) at most every 300 ms. */
async function readWithProgress(response: DownloadResponse, report: (received: number, size?: number) => Promise<void> | undefined): Promise<Uint8Array> {
  const size = Number(response.headers.get("content-length")) || undefined;
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let received = 0, reportedAt = 0;
  const reader = response.body.getReader();
  await report(0, size);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (Date.now() - reportedAt > 300) { reportedAt = Date.now(); await report(received, size); }
  }
  await report(received, size ?? received);
  const data = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return data;
}

/** Pacing for downloads, so a site is not hit faster than a person would and a refusal is respected. */
export interface DownloadPacing {
  /** Files downloaded at the same time; 1 when left out. */
  parallel?: number;
  /** Wait before each download after the first; downloads running side by side each wait on their own. */
  delayMs: number;
  /** Wait after the site refuses a download (HTTP 403 or 429) before trying it once more. */
  backoffMs: number;
  /** Refused downloads in a row after which the job stops asking this site. */
  maxRefusals: number;
}
export const defaultDownloadPacing: DownloadPacing = { parallel: 3, delayMs: 1_500, backoffMs: 120_000, maxRefusals: 3 };
/** The site says the file is gone for good; any other failure may pass and is tried again by a later download. */
const goneForGood = (cause: unknown) => /HTTP (404|410)$/.exec(message(cause))?.[0];
const refused = (cause: unknown) => /HTTP (403|429)\b/.test(message(cause));
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export async function downloadSourceSiteFiles(root: string, siteId: string, urls: string[], progress: SourcePdfSyncProgress,
  browserFetch: DownloadFetch, pacing = defaultDownloadPacing) {
  const site = (await readSourceSites(root)).find(item => item.id === siteId);
  if (!site) throw new Error("This site no longer exists.");
  // The site's own wait between downloads wins over the default one, and keeps its downloads one at a time.
  if (site.downloadDelaySeconds !== undefined && pacing === defaultDownloadPacing)
    pacing = { ...pacing, delayMs: site.downloadDelaySeconds * 1000, ...(site.downloadDelaySeconds > 0 ? { parallel: 1 } : {}) };
  const scan = await readScanResult(root, siteId);
  const chosen = new Set(urls);
  const listed = (scan?.files ?? []).filter(file => chosen.has(file.url));
  if (!listed.length) throw new Error("None of the chosen files are in the site's last scan. Scan the site again.");
  const stored = await serialized(() => storedUrls(root, site, listed));
  const deadBefore = await readDeadLinks(root);
  const pending = listed.filter(file => !stored.has(file.url) && !deadBefore[file.url]);
  const totals = { downloaded: 0, duplicates: 0, failed: 0 };
  await progress.setTotal(pending.length, `${site.name}: downloading ${pending.length} files`);
  await progress.tasks?.define(pending.map(file => ({ id: file.url, label: downloadTaskLabel(file) })));
  let refusalsInARow = 0;
  /** The one worker that goes on after the site refuses a download; the others stop, so it is asked one file at a time. */
  let onlyWorker: number | undefined;
  let stopped = false;
  const queue = pending.entries();
  const download = async (worker: number) => {
    while (!stopped && (onlyWorker === undefined || onlyWorker === worker)) {
      const next = queue.next();
      if (next.done) return;
      const [position, file] = next.value;
      if (refusalsInARow >= pacing.maxRefusals) {
        // The site keeps refusing: stop asking it and leave the rest for a later retry.
        const reason = `Not tried: ${site.name} refused ${refusalsInARow} downloads in a row. Retry the job later.`;
        await progress.tasks?.finish(file.url, "skipped", reason);
        totals.failed += 1;
        await progress.advance(`Skipped ${file.url}.`);
        continue;
      }
      await progress.checkpoint();
      // The next file's task starts with the wait, so it shows as in progress (counting down) and its time includes the wait.
      await progress.tasks?.start(file.url);
      if (position > 0 && pacing.delayMs) {
        if (pacing.delayMs >= 3000) await progress.report(`${site.name}: waiting ${Math.round(pacing.delayMs / 1000)}s before the next file, so the site is not asked too fast`);
        for (let left = pacing.delayMs; left > 0; left -= 1000) {
          if (pacing.delayMs >= 3000) await progress.tasks?.update(file.url, { detail: `Waiting: starting in ${Math.ceil(left / 1000)}s, so the site is not asked too fast.` });
          await wait(Math.min(1000, left));
          await progress.checkpoint();
        }
        await progress.tasks?.update(file.url, { detail: "Downloading." });
      }
      try {
        const fetchFile = () => browserFetch(file.url);
        const response = await fetchFile().catch(async cause => {
          if (!refused(cause)) throw cause;
          onlyWorker ??= worker;
          const code = message(cause).replace(/^.*: /, "");
          await progress.warn(`${site.name} refused ${file.url} (${code}); waiting ${Math.round(pacing.backoffMs / 1000)}s before trying once more.`);
          // Count the wait down on the task, so it does not look stuck.
          for (let left = pacing.backoffMs; left > 0; left -= 1000) {
            await progress.tasks?.update(file.url, { detail: `The site refused it (${code}); trying once more in ${Math.ceil(left / 1000)}s.` });
            await wait(Math.min(1000, left));
            await progress.checkpoint();
          }
          await progress.tasks?.update(file.url, { detail: "Trying once more." });
          return fetchFile();
        });
        refusalsInARow = 0;
        const data = await readWithProgress(response, (received, size) => progress.tasks?.update(file.url, {
          completed: received, ...(size ? { total: size } : {}),
          detail: size ? `${formatSize(received)} of ${formatSize(size)}` : `${formatSize(received)} received`,
        }));
        const downloadName = dispositionName(response.headers.get("content-disposition"));
        if (!data.byteLength) throw new Error("the site sent an empty file");
        const contentType = response.headers.get("content-type") ?? "";
        const extension = downloadedFileType(data, file.extension || fileExtension(`file:///${downloadName ?? ""}`), contentType);
        // Google Drive answers a private file with its sign-in page, and a very large one with a "can't scan for viruses" page.
        if (extension === "html" && googleDriveFileId(file.url))
          throw new Error("Google Drive sent a web page instead of the file: it is not shared with anyone who has the link, or it is too large to download directly");
        if (extension !== (file.extension || extension))
          await progress.warn(`${file.url} was saved as .${extension}: the site sent ${contentType || "a file"} rather than .${file.extension}.`);
        const result = await serialized(() => storeFile(root, site, { ...file, extension }, data, downloadName));
        if (result.duplicateOf) totals.duplicates += 1; else totals.downloaded += 1;
        await progress.tasks?.finish(file.url, result.duplicateOf ? "skipped" : "completed",
          result.duplicateOf ? `Same file as ${result.duplicateOf}; not stored twice.` : `Saved ${result.file}.`, { file: result.file });
        await progress.advance(result.duplicateOf ? `${file.url} is the same file as ${result.duplicateOf}; not stored twice.` : `Saved ${result.file}.`);
      } catch (cause) {
        if (/cancelled/.test(message(cause))) throw cause;
        if (refused(cause)) refusalsInARow += 1;
        totals.failed += 1;
        const gone = goneForGood(cause);
        if (gone) await setDeadLink(root, file.url, gone);
        await progress.tasks?.finish(file.url, "failed", gone ? `Link no longer works (${gone}). Later downloads skip this file.` : message(cause));
        await progress.warn(`${site.name}: could not download ${file.url}: ${message(cause)}`);
        await progress.advance(`Skipped ${file.url}.`);
      }
    }
  };
  // A cancelled job ends only once every worker has stopped, so none still writes files afterwards.
  const workers = await Promise.allSettled(Array.from({ length: Math.max(1, pacing.parallel ?? 1) }, (_, worker) =>
    download(worker).catch(cause => { stopped = true; throw cause; })));
  const broken = workers.find(result => result.status === "rejected");
  if (broken) throw broken.reason;
  const files = scan?.files ?? [];
  const nowStored = await serialized(() => storedUrls(root, site, files));
  const dead = await readDeadLinks(root);
  await recordSourceSiteScan(root, site.id, {
    ...site.lastScan, at: site.lastScan?.at ?? scan!.scannedAt, found: files.length, notDownloaded: files.filter(file => !nowStored.has(file.url) && !dead[file.url]).length,
  });
  await progress.report(`Downloaded ${totals.downloaded} files; ${totals.duplicates} were copies of stored files and ${totals.failed} failed.`);
  return totals;
}

/** A download subtask's name: contest, year and level when the scan found them, else the link text. */
function downloadTaskLabel(file: FoundSourceFile) {
  const level = file.answersFor ? `${file.answersFor} answers` : file.level;
  const known = [file.contest, file.year, level].filter(Boolean).join(" ");
  return known || file.label || file.url;
}

async function storeFile(root: string, site: SourceSite, file: FoundSourceFile, data: Uint8Array, downloadName?: string): Promise<{ file: string; duplicateOf?: string }> {
  const folder = archiveFolderFor(file, site);
  const index = await readArchiveIndex(root, folder);
  const hash = sha256(data);
  const same = (await knownHashes(root, folder, index)).get(hash);
  if (same) {
    same.aliases = [...new Set([...same.aliases ?? [], file.url])].filter(url => url !== same.url);
    if (same.site !== site.indexSite) same.alsoFrom = [...new Set([...same.alsoFrom ?? [], site.indexSite])];
    await writeArchiveIndex(root, folder, index);
    const stored = `sources/${folder}/${same.file}`;
    return { file: stored, duplicateOf: stored };
  }
  const base = archiveFileName(file, site, downloadName);
  const taken = new Set(index.map(entry => entry.file.replace(/^sources\/[^/]+\//, "")));
  let name = base;
  for (let suffix = 0; taken.has(name) || await fs.access(path.join(root, "sources", folder, name)).then(() => true, () => false); suffix += 1)
    name = base.replace(/(\.[a-z0-9]+)?$/i, `-${hash.slice(suffix * 8, suffix * 8 + 8)}$1`);
  const absolute = path.join(root, "sources", folder, name);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, data, { flag: "wx" });
  const stale = index.findIndex(entry => entry.url === file.url);
  if (stale >= 0) index.splice(stale, 1);
  index.push({
    ...(file.year ? { year: file.year } : {}), ...(file.level ? { level: file.level } : {}), ...(file.contest ? { contest: file.contest } : {}),
    site: site.indexSite, url: file.url, file: name, bytes: data.byteLength, sha256: hash, label: file.label, downloadedAt: new Date().toISOString(),
  });
  await writeArchiveIndex(root, folder, index);
  return { file: `sources/${folder}/${name}` };
}

/** Scans the given sites one after another; a site that fails is logged, recorded and left for the next scan. */
export async function rescanSourceSites(root: string, siteIds: string[], progress: SourcePdfSyncProgress, renderPage?: RenderPageLinks) {
  const sites = (await readSourceSites(root)).filter(site => siteIds.includes(site.id));
  if (!sites.length) throw new Error("None of the chosen sites exist any more.");
  const totals = { found: 0, notDownloaded: 0 };
  await progress.setTotal(sites.length, `Scanning ${sites.length} sites`);
  for (const site of sites) {
    await progress.checkpoint();
    let summary: SourceSiteScanSummary;
    try { summary = await scanSite(root, site, progress, renderPage); }
    catch (cause) {
      if (/cancelled/.test(message(cause))) throw cause;
      summary = { at: new Date().toISOString(), found: 0, notDownloaded: 0, error: message(cause) };
      await progress.warn(`${site.name} could not be scanned: ${message(cause)}`);
    }
    await recordSourceSiteScan(root, site.id, summary);
    totals.found += summary.found; totals.notDownloaded += summary.notDownloaded;
    await progress.advance(`${site.name}: ${summary.error ? "scan failed" : `${summary.found} files listed`}.`);
  }
  await progress.report(`Listed ${totals.found} files; ${totals.notDownloaded} are not downloaded yet.`);
  return totals;
}
