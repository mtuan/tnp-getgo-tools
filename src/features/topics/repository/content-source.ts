import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { readdir } from "node:fs/promises";

const groupedTopics = new AsyncLocalStorage<Map<string, string>>();

export function groupedContentTopics() {
  return groupedTopics.getStore();
}

export function withContentDataset<T>(repositoryPath: string, dataset: unknown, operation: () => Promise<T>): Promise<T> {
  if (dataset === "v3") return withGroupedContentV3(repositoryPath, operation);
  if (dataset === undefined || dataset === "v2") return operation();
  throw new Error("Invalid content dataset.");
}

export async function withGroupedContentV3<T>(repositoryPath: string, operation: () => Promise<T>): Promise<T> {
  const root = path.join(repositoryPath, "content-v3");
  const readDirectories = async (directory: string) => (await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  })).filter(entry => entry.isDirectory()).map(entry => entry.name);
  const topics = new Map<string, string>();
  for (const family of await readDirectories(root)) {
    if (!/^[A-Z][A-Z0-9_-]*$/.test(family) && family !== "topics") continue;
    const familyPath = path.join(root, family);
    const candidates = [familyPath, ...(family === "topics"
      ? (await readDirectories(familyPath)).filter(name => /^[A-Z][A-Z0-9_-]*$/.test(name)).map(name => path.join(familyPath, name))
      : [])];
    for (const parent of candidates) {
      for (const id of await readDirectories(parent)) {
        if (!/^[a-z][a-z0-9_-]*$/.test(id)) continue;
        if (topics.has(id)) throw new Error(`Duplicate v3 topic: ${id}.`);
        topics.set(id, path.join(parent, id));
      }
    }
  }
  return groupedTopics.run(topics, operation);
}

export type GetGoContentSource = "content" | "content-v2";

export function getGoContentSource(): GetGoContentSource {
  const configured = process.env.GETGO_CONTENT_SOURCE?.trim() || "content-v2";
  if (configured !== "content" && configured !== "content-v2")
    throw new Error('GETGO_CONTENT_SOURCE must be either "content" or "content-v2".');
  return configured;
}

export function contentDirectoryRoot(repositoryPath: string): string {
  return path.join(path.resolve(repositoryPath), getGoContentSource());
}

export function contentTopicsRoot(repositoryPath: string): string {
  return path.join(contentDirectoryRoot(repositoryPath), "topics");
}
