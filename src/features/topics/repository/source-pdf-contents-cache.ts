import { promises as fs } from "node:fs";
import path from "node:path";
import { upgradedPdfSummary, usablePdfSummary, type PdfContents } from "../domain/source-pdf-exams.js";

export interface CachedPdfContents extends PdfContents { size: number; mtimeMs: number }

/** Kept with the saved scan pages: local, out of git. */
export const pdfContentsCachePath = (root: string) => path.join(root, "sources", "site-scans", "pages", "pdf-contents.json");

export async function readPdfContentsCache(root: string): Promise<Record<string, CachedPdfContents>> {
  try { return JSON.parse(await fs.readFile(pdfContentsCachePath(root), "utf8")) as Record<string, CachedPdfContents>; } catch { return {}; }
}

/**
 * The cached page summaries of the given PDFs (paths relative to sources/) that were read and have not changed since.
 * `forShowing`: older summaries too, brought up to date as far as they can be (Read PDFs still reads them again).
 */
export async function cachedPdfContents(root: string, files: string[], forShowing = false): Promise<Map<string, PdfContents>> {
  const cache = await readPdfContentsCache(root);
  const result = new Map<string, PdfContents>();
  await Promise.all(files.map(async file => {
    const cached = cache[file];
    if (!cached || !(usablePdfSummary(cached) || forShowing && cached.version === 3)) return;
    const stat = await fs.stat(path.join(root, "sources", ...file.split("/"))).catch(() => null);
    if (stat && stat.size === cached.size && stat.mtimeMs === cached.mtimeMs) result.set(file, forShowing ? upgradedPdfSummary(cached) : cached);
  }));
  return result;
}
