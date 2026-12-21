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

async function extractionOf(directory: string, sha: string): Promise<boolean> {
  const document = await fs.readFile(path.join(directory, "document.json"), "utf8").then(JSON.parse).catch(() => null) as { source?: { sha256?: string } } | null;
  return document?.source?.sha256 === sha;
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
