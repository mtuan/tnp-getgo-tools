import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";

const cache = new Map<string, { size: number; mtimeMs: number; sha256: string }>();

/** SHA-256 of a file, cached by path, size and modification time. */
export async function fileSha256(file: string): Promise<string> {
  const stat = await fs.stat(file);
  const cached = cache.get(file);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.sha256;
  const sha256 = createHash("sha256").update(await fs.readFile(file)).digest("hex");
  cache.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, sha256 });
  return sha256;
}
