import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export interface RegisteredSourceAsset {
  id: string;
  page: number;
  asset: string;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  sha256: string;
  sourceElementIds: string[];
}

const writes = new Map<string, Promise<unknown>>();

export async function readSourceAssetRegistry(directory: string): Promise<RegisteredSourceAsset[]> {
  try { return JSON.parse(await fs.readFile(path.join(directory, "derived-assets.json"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

export async function registerSourceAsset(directory: string, bytes: Buffer, metadata: Omit<RegisteredSourceAsset, "id" | "asset" | "sha256">, target: string) {
  const previous = writes.get(directory) ?? Promise.resolve();
  const pending = previous.catch(() => undefined).then(() => writeSourceAsset(directory, bytes, metadata, target));
  writes.set(directory, pending);
  try { return await pending; }
  finally { if (writes.get(directory) === pending) writes.delete(directory); }
}

async function writeSourceAsset(directory: string, bytes: Buffer, metadata: Omit<RegisteredSourceAsset, "id" | "asset" | "sha256">, target: string) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const id = `page-${String(metadata.page).padStart(3, "0")}-${target.replace(/[^a-zA-Z0-9-]/g, "-")}-${sha256.slice(0, 16)}`;
  const asset = `assets/${id}.png`;
  await fs.mkdir(path.join(directory, "assets"), { recursive: true });
  await fs.writeFile(path.join(directory, asset), bytes);
  const entries = await readSourceAssetRegistry(directory);
  const entry = { ...metadata, id, asset, sha256 };
  const temporary = path.join(directory, `derived-assets-${process.pid}.tmp`);
  await fs.writeFile(temporary, JSON.stringify([...entries.filter(item => item.id !== id), entry], null, 2) + "\n");
  await fs.rename(temporary, path.join(directory, "derived-assets.json"));
  return entry;
}
