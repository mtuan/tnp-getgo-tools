import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import path from "node:path";

/**
 * Full extractions of source PDFs (every page's text, images and drawings, as an import extracts them), kept by
 * the PDF's SHA-256 under the local saved scan pages folder (not in git), so a later import of the same PDF reuses
 * the extraction instead of reading the PDF again.
 */
export const sourceExtractCacheFolder = (root: string) => path.join(root, "sources", "site-scans", "pages", "extracts");

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

type ExtractedPages = Array<{ width?: number; height?: number; elements?: Array<{ type?: string; role?: string; text?: string; bbox?: number[] }> }>;

/**
 * An extraction by an older extractor of a PDF without any text layer (its letters are drawn as shapes), where some
 * pages were not rendered, or of a scan it did not recognize because a watermark or logo lies on it. Their questions
 * or pictures cannot be read, so the PDF must be extracted again.
 */
export function hasUnreadablePages(document: { pages?: ExtractedPages } | null): boolean {
  const pages = document?.pages ?? [];
  if (pages.some(page => page.elements?.some(element => element.type === "text" && element.text?.trim()))) return false;
  // The extractor renders such a page from 20 drawings (TEXTLESS_DOCUMENT_DRAWINGS in extract.py).
  return pages.some(({ width = 0, height = 0, elements = [] }) => !elements.some(element => element.role === "scanned-page")
    && (elements.filter(element => element.type === "drawing").length >= 20
      || elements.some(({ type, role, bbox }) => type === "image" && !role && width > 0 && height > 0 && bbox?.length === 4
        && Math.min(bbox[2]!, width) - Math.max(bbox[0]!, 0) >= 0.95 * width
        && Math.min(bbox[3]!, height) - Math.max(bbox[1]!, 0) >= 0.95 * height)));
}

async function extractionOf(directory: string, sha: string): Promise<boolean> {
  const document = await fs.readFile(path.join(directory, "document.json"), "utf8").then(JSON.parse).catch(() => null) as { source?: { sha256?: string }; pages?: ExtractedPages } | null;
  return document?.source?.sha256 === sha && !hasUnreadablePages(document);
}

/** The cached extraction of this PDF (absolute path), when one was saved for the same bytes. */
export async function cachedSourceExtraction(root: string, pdf: string): Promise<string | null> {
  const sha = await sha256(pdf).catch(() => null);
  if (!sha) return null;
  const directory = path.join(sourceExtractCacheFolder(root), sha);
  return await extractionOf(directory, sha) ? directory : null;
}

/** Extractions running now, by the PDF's SHA-256: two copies of one PDF extracted at once share the work. */
const running = new Map<string, Promise<"cached" | "extracted">>();

/** Extracts a stored source PDF (path relative to sources/) into the cache, unless it is there already. */
export async function cacheSourceExtraction(root: string, file: string): Promise<"cached" | "extracted"> {
  if (file.split("/").includes("..")) throw new Error(`Invalid source path: ${file}`);
  const pdf = path.join(root, "sources", ...file.split("/"));
  const sha = await sha256(pdf);
  const directory = path.join(sourceExtractCacheFolder(root), sha);
  const pending = running.get(directory);
  if (pending) return pending.then(() => "cached");
  const task = extractInto(root, pdf, sha, directory).finally(() => running.delete(directory));
  running.set(directory, task);
  return task;
}

async function extractInto(root: string, pdf: string, sha: string, directory: string): Promise<"cached" | "extracted"> {
  if (await extractionOf(directory, sha)) return "cached";
  await fs.rm(directory, { recursive: true, force: true });
  await fs.mkdir(path.dirname(directory), { recursive: true });
  // The saved scan pages folder is local only.
  await fs.writeFile(path.join(path.dirname(sourceExtractCacheFolder(root)), ".gitignore"), "*\n", "utf8");
  // Loaded here: the extractor's module needs Electron, which the cache lookup used by imports does not.
  const { createExtraction } = await import("./pdf-source-extraction.js");
  await createExtraction(root, pdf, directory);
  return "extracted";
}
