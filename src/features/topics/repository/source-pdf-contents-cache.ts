import { promises as fs } from "node:fs";
import path from "node:path";
import { pdfSummaryVersion, type PdfContents } from "../domain/source-pdf-exams.js";

export interface CachedPdfContents extends PdfContents { size: number; mtimeMs: number }

/** Kept with the saved scan pages: local, out of git. */
export const pdfContentsCachePath = (root: string) => path.join(root, "sources", "site-scans", "pages", "pdf-contents.json");

export async function readPdfContentsCache(root: string): Promise<Record<string, CachedPdfContents>> {
  try { return JSON.parse(await fs.readFile(pdfContentsCachePath(root), "utf8")) as Record<string, CachedPdfContents>; } catch { return {}; }
}

/** The cached page summaries of the given PDFs (paths relative to sources/) that were read and have not changed since. */
export async function cachedPdfContents(root: string, files: string[]): Promise<Map<string, PdfContents>> {
  const cache = await readPdfContentsCache(root);
  const result = new Map<string, PdfContents>();
  await Promise.all(files.map(async file => {
    const cached = cache[file];
    if (!cached || cached.version !== pdfSummaryVersion) return;
    const stat = await fs.stat(path.join(root, "sources", ...file.split("/"))).catch(() => null);
    if (stat && stat.size === cached.size && stat.mtimeMs === cached.mtimeMs) result.set(file, cached);
  }));
  return result;
}
