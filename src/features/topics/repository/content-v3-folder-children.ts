import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV3FolderManifestSchema } from "../domain/content-v3-folder-manifest.js";
import { contentV3FolderKind } from "./content-v3-folder-kind.js";

export interface ContentV3FolderEntry { path: string; label: string; hasChildren: boolean; acceptsQuizzes: boolean }

const ignored = new Set(["answer-checks", "assets", "icons", "node_modules", "questions", "quizzes", "resources", "source-extract"]);
const exists = (file: string) => fs.access(file).then(() => true, () => false);

async function folderLabel(directory: string): Promise<string> {
  const manifestPath = path.join(directory, "manifest.json");
  const topicPath = path.join(directory, "topic.json");
  let fields: Record<string, unknown> | undefined;
  if (await exists(manifestPath))
    fields = contentV3FolderManifestSchema.parse(JSON.parse(await fs.readFile(manifestPath, "utf8"))).fields;
  else if (await exists(topicPath)) fields = JSON.parse(await fs.readFile(topicPath, "utf8")) as Record<string, unknown>;
  const title = fields?.title;
  if (typeof title === "string" && title.trim()) return title;
  if (title && typeof title === "object") {
    const localized = title as Record<string, unknown>;
    const value = localized.en ?? localized.vi;
    if (typeof value === "string" && value.trim()) return value;
  }
  return path.basename(directory);
}

async function topicDirectories(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const candidates = entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && !ignored.has(entry.name))
    .map(entry => path.join(directory, entry.name));
  const kinds = await Promise.all(candidates.map(candidate => contentV3FolderKind(candidate)));
  return candidates.filter((_, index) => kinds[index] === "topic");
}

async function acceptsQuizzes(directory: string): Promise<boolean> {
  if (await exists(path.join(directory, "topic.json"))) return true;
  const manifestPath = path.join(directory, "manifest.json");
  if (!await exists(manifestPath)) return false;
  return contentV3FolderManifestSchema.parse(
    JSON.parse(await fs.readFile(manifestPath, "utf8")),
  ).type === "topic";
}

export async function listContentV3FolderChildren(root: string, directory: string): Promise<ContentV3FolderEntry[]> {
  const children = await topicDirectories(directory);
  return Promise.all(children.sort((left, right) => left.localeCompare(right)).map(async child => ({
    path: path.relative(root, child).split(path.sep).join("/"),
    label: await folderLabel(child),
    hasChildren: (await topicDirectories(child)).length > 0,
    acceptsQuizzes: await acceptsQuizzes(child),
  })));
}
