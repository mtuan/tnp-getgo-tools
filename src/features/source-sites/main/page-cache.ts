import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fetchHtml } from "../../source-pdf-sync/main/source-pdf-sync-service.js";

/** How long a page read by an earlier scan is reused instead of being fetched again. */
export const pageCacheMaxAgeMs = 7 * 24 * 60 * 60 * 1000;

interface CachedPage {
  fetchedAt: string;
  /** The saved HTML, relative to the site's cache folder; absent when the page could not be read. */
  file?: string;
  error?: string;
}

/** Reads pages for one site's scan, reusing the copies an earlier scan saved. */
export interface PageFetcher {
  /** A page's HTML. `fresh` always fetches it (the start page, so new papers show up). */
  read(url: string, fresh?: boolean): Promise<string>;
  /** Writes the list of saved pages. */
  save(): Promise<void>;
  readonly stats: { fetched: number; reused: number };
}

/**
 * Pages are saved in sources/site-scans/pages/<site id>/, one HTML file per page plus pages.json, which lists every
 * page read with when it was read and, for a page that failed, why. The folder is kept out of git.
 */
export const pageCacheFolder = (root: string, siteId: string) => path.join(root, "sources", "site-scans", "pages", siteId);

export async function openPageFetcher(root: string, siteId: string, now = () => Date.now(), fetchPage = fetchHtml): Promise<PageFetcher> {
  const folder = pageCacheFolder(root, siteId);
  const manifestPath = path.join(folder, "pages.json");
  const pages: Record<string, CachedPage> = await fs.readFile(manifestPath, "utf8")
    .then(text => (JSON.parse(text) as { pages?: Record<string, CachedPage> }).pages ?? {}, () => ({}));
  const stats = { fetched: 0, reused: 0 };
  let changed = false;

  const reusable = (entry: CachedPage | undefined) => entry && now() - Date.parse(entry.fetchedAt) < pageCacheMaxAgeMs ? entry : undefined;

  return {
    stats,
    async read(url, fresh = false) {
      const cached = fresh ? undefined : reusable(pages[url]);
      if (cached?.error) { stats.reused += 1; throw new Error(cached.error); }
      if (cached?.file) {
        const html = await fs.readFile(path.join(folder, cached.file), "utf8").catch(() => undefined);
        if (html !== undefined) { stats.reused += 1; return html; }
      }
      stats.fetched += 1;
      changed = true;
      const fetchedAt = new Date(now()).toISOString();
      try {
        const html = await fetchPage(url);
        const file = `${createHash("sha1").update(url).digest("hex")}.html`;
        await fs.mkdir(folder, { recursive: true });
        await fs.writeFile(path.join(folder, file), html, "utf8");
        pages[url] = { fetchedAt, file };
        return html;
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        // A timeout or a refusal may pass; only a missing page is remembered as failed.
        if (/HTTP (404|410)\b/.test(error)) pages[url] = { fetchedAt, error };
        throw cause;
      }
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
