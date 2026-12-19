import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import path from "node:path";

interface CachedHash { size: number; mtimeMs: number; sha256: string }

const cache = new Map<string, CachedHash>();
let cacheFile: string | null = null;
let loaded: Promise<void> | null = null;
let dirty = false;

/**
 * Keeps the hashes on disk, in the given file, so the source site pages do not hash every V3 source PDF and archive
 * file again after Tools restarts. Entries are keyed by absolute path and only reused while size and mtime match.
 */
export function useFileHashCache(file: string): Promise<void> {
  if (cacheFile === file && loaded) return loaded;
  cacheFile = file;
  loaded = fs.readFile(file, "utf8").then(text => {
    for (const [key, value] of Object.entries(JSON.parse(text) as Record<string, CachedHash>)) if (!cache.has(key)) cache.set(key, value);
  }, () => undefined);
  return loaded;
}

/** Writes new hashes to the cache file, if one is in use. */
export async function saveFileHashCache(): Promise<void> {
  if (!cacheFile || !dirty) return;
  dirty = false;
  await fs.mkdir(path.dirname(cacheFile), { recursive: true });
  const temporary = `${cacheFile}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(Object.fromEntries(cache)), "utf8");
  await fs.rename(temporary, cacheFile);
}

/** SHA-256 of a file, cached by path, size and modification time. */
export async function fileSha256(file: string): Promise<string> {
  const stat = await fs.stat(file);
  const cached = cache.get(file);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.sha256;
  // Streamed, so a large PDF is never held in memory whole.
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  const sha256 = hash.digest("hex");
  cache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, sha256 });
  dirty = true;
  return sha256;
}
