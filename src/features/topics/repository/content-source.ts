import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { readdir } from "node:fs/promises";
import { discoverContentV3Folders, type ContentV3FolderIndex } from "./content-v3-folder-discovery.js";

const groupedFolders = new AsyncLocalStorage<ContentV3FolderIndex>();

export function groupedQuizQuestionsRoute(repository: string, topicDirectory: string, quizId: string) {
  const segments = path.relative(path.join(repository, "content-v3"), topicDirectory).split(path.sep).filter(Boolean);
  if (segments[0] === "topics") segments.shift();
  return `/v2/topics/content-v3/${segments.map(encodeURIComponent).join("/")}/quizzes/${encodeURIComponent(quizId)}?tab=questions`;
}

export function archivedQuizRouteParts(route: string | undefined) {
  const match = route?.match(/^\/v2\/topics\/content-v3\/(?:[^/?]+\/)*([a-z0-9_-]+)\/quizzes\/([a-z0-9_-]+)(?=\?|$)/);
  return match ? { topicId: match[1], quizId: match[2] } : undefined;
}

export function groupedContentTopics() {
  const index = groupedFolders.getStore();
  return index ? new Map([...index.topics].map(([id, node]) => [id, node.directory])) : undefined;
}

export function groupedContentV3Folders() {
  return groupedFolders.getStore();
}

export function groupedContentV3TopicId(relativePath: string) {
  const normalized = relativePath.split(/[\\/]/).filter(Boolean).map(decodeURIComponent).join(path.sep);
  const index = groupedFolders.getStore();
  if (!index) return undefined;
  if (index.topics.has(normalized)) return normalized;
  return [...index.topics.values()].find(node => {
    const raw = path.relative(index.root, node.directory);
    const relative = raw.startsWith(`topics${path.sep}`) ? raw.slice(`topics${path.sep}`.length) : raw;
    return relative === normalized;
  })?.id;
}

export function withContentDataset<T>(repositoryPath: string, dataset: unknown, operation: () => Promise<T>): Promise<T> {
  if (dataset === "v3") return withGroupedContentV3(repositoryPath, operation);
  if (dataset === undefined || dataset === "v2") return operation();
  throw new Error("Invalid content dataset.");
}

export async function withGroupedContentV3<T>(repositoryPath: string, operation: () => Promise<T>): Promise<T> {
  const root = path.join(repositoryPath, "content-v3");
  await readdir(root).catch(error => { if (error.code !== "ENOENT") throw error; });
  return groupedFolders.run(await discoverContentV3Folders(root), operation);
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
