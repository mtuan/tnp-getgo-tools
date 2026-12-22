import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { extractLinks, type HtmlLink } from "../../source-pdf-sync/domain/source-pdf-sync.js";
import { fetchHtml } from "../../source-pdf-sync/main/source-pdf-sync-service.js";

/** How long a page read by an earlier scan is reused instead of being fetched again. */
export const pageCacheMaxAgeMs = 7 * 24 * 60 * 60 * 1000;

/** Waits after a site answers "too many requests" (HTTP 429) or "unavailable" (503); then the page is skipped. */
/**
 * The version of the link reader the saved pages were read with. Raise it when `extractLinks` finds links it did not
 * before (2: documents embedded in <iframe>/<embed>/<object> and files shown through a viewer link), so pages
 * saved by an older reader are fetched again instead of hiding those links for a week.
 */
export const pageCacheLinkVersion = 2;

export const busyBackoffMs = [15_000, 30_000, 60_000, 120_000];

interface CachedPage {
  fetchedAt: string;
  /** The page's links, gzipped JSON, relative to the site's cache folder; absent when the page could not be read. */
  file?: string;
  error?: string;
  /** The link reader version it was read with (see `pageCacheLinkVersion`); absent means 1. */
  linkVersion?: number;
}

/** Reads pages for one site's scan, reusing the copies an earlier scan saved. */
export interface PageFetcher {
  /**
   * The links on a page. `fresh` always fetches it (the start page, so new papers show up), falling back to the
   * saved copy, however old, when the site cannot be reached.
   */
  read(url: string, fresh?: boolean): Promise<HtmlLink[]>;
  /** Writes the list of saved pages. */
  save(): Promise<void>;
  readonly stats: { fetched: number; reused: number };
}

export interface PageFetcherOptions {
  now?: () => number;
  fetchPage?: (url: string) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  /** Called before waiting out a busy site, so the job can say why it is paused. */
  onBusy?: (url: string, waitMs: number) => Promise<void> | void;
}

/**
 * Pages are saved in sources/site-scans/pages/<site id>/: one gzipped list of links per page (a page's full HTML can
 * be most of a megabyte) plus pages.json, which lists every page read, when, and why a missing page failed. The
 * folder is kept out of git.
 */
export const pageCacheFolder = (root: string, siteId: string) => path.join(root, "sources", "site-scans", "pages", siteId);

const busy = (error: string) => /HTTP (429|503)\b/.test(error);
const describe = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export async function openPageFetcher(root: string, siteId: string, options: PageFetcherOptions = {}): Promise<PageFetcher> {
  const { now = () => Date.now(), fetchPage = fetchHtml, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)), onBusy } = options;
  const folder = pageCacheFolder(root, siteId);
  const manifestPath = path.join(folder, "pages.json");
  const pages: Record<string, CachedPage> = await fs.readFile(manifestPath, "utf8")
    .then(text => (JSON.parse(text) as { pages?: Record<string, CachedPage> }).pages ?? {}, () => ({}));
  const stats = { fetched: 0, reused: 0 };
  let changed = false;
  // Pages saved as full HTML by an earlier version are dropped: they are large, and their links are read again.
  for (const [url, entry] of Object.entries(pages)) if (entry.file && !entry.file.endsWith(".json.gz")) {
    await fs.rm(path.join(folder, entry.file), { force: true });
    delete pages[url];
    changed = true;
  }
  // Every reader waits while the site is busy, so the scan slows down as a whole instead of retrying in parallel.
  let pausedUntil = 0;

  const saved = async (entry: CachedPage | undefined) => {
    if (!entry?.file?.endsWith(".json.gz")) return undefined;
    try { return JSON.parse(gunzipSync(await fs.readFile(path.join(folder, entry.file))).toString("utf8")) as HtmlLink[]; }
    catch { return undefined; }
  };

  const fetchPolitely = async (url: string): Promise<string> => {
    for (let attempt = 0; ; attempt += 1) {
      if (pausedUntil > now()) await sleep(pausedUntil - now());
      try { return await fetchPage(url); }
      catch (cause) {
        if (!busy(describe(cause)) || attempt >= busyBackoffMs.length) throw cause;
        const waitMs = busyBackoffMs[attempt];
        pausedUntil = Math.max(pausedUntil, now() + waitMs);
        await onBusy?.(url, waitMs);
      }
    }
  };

  return {
    stats,
    async read(url, fresh = false) {
      const entry = pages[url];
      // A page read by an older link reader may miss links: it is only kept as a fallback for an unreachable start page.
      const recent = entry && (entry.linkVersion ?? 1) >= pageCacheLinkVersion && now() - Date.parse(entry.fetchedAt) < pageCacheMaxAgeMs;
      if (!fresh && recent && entry.error) { stats.reused += 1; throw new Error(entry.error); }
      const cached = !fresh && recent ? await saved(entry) : undefined;
      if (cached) { stats.reused += 1; return cached; }
      stats.fetched += 1;
      changed = true;
      const fetchedAt = new Date(now()).toISOString();
      let links: HtmlLink[];
      try { links = extractLinks(await fetchPolitely(url), url); }
      catch (cause) {
        const error = describe(cause);
        // The start page falls back to its saved copy, so one refusal does not fail the whole site.
        const fallback = fresh ? await saved(entry) : undefined;
        if (fallback) return fallback;
        // A missing page is remembered; a busy or timed-out one is tried again next scan.
        if (/HTTP (404|410)\b/.test(error)) pages[url] = { fetchedAt, error, linkVersion: pageCacheLinkVersion };
        throw cause;
      }
      const file = `${createHash("sha1").update(url).digest("hex")}.json.gz`;
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, file), gzipSync(JSON.stringify(links)));
      pages[url] = { fetchedAt, file, linkVersion: pageCacheLinkVersion };
      return links;
    },
    async save() {
      if (!changed) return;
      await fs.mkdir(folder, { recursive: true });
      // The saved pages are a local cache: never commit them with the quizzes repository.
      await fs.writeFile(path.join(folder, "..", ".gitignore"), "*\n", "utf8");
      const temporary = `${manifestPath}.${process.pid}.tmp`;
      await fs.writeFile(temporary, `${JSON.stringify({ pages }, null, 2)}\n`, "utf8");
      await fs.rename(temporary, manifestPath);
    },
  };
}
