import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV3FolderManifestSchema, type ContentV3FolderManifest } from "../domain/content-v3-folder-manifest.js";

export interface ContentV3FolderNode {
  id: string;
  type: "topic" | "quiz";
  directory: string;
  manifestPath: string;
  fields: Record<string, unknown>;
  configuration: Record<string, unknown>;
  parentTopicId?: string;
  legacy: boolean;
}

export interface ContentV3FolderIndex {
  root: string;
  topics: Map<string, ContentV3FolderNode>;
  quizzes: Map<string, ContentV3FolderNode>;
}

const ignored = new Set(["answer-checks", "assets", "questions", "resources", "source-extract", "icons", "node_modules"]);
const read = async (file: string) => JSON.parse(await fs.readFile(file, "utf8"));
const exists = (file: string) => fs.access(file).then(() => true, () => false);

function add(index: ContentV3FolderIndex, node: ContentV3FolderNode) {
  const target = node.type === "topic" ? index.topics : index.quizzes;
  const key = node.type === "topic" ? node.id : `${node.parentTopicId}/${node.id}`;
  if (target.has(key)) throw new Error(`Duplicate V3 ${node.type}: ${key}.`);
  target.set(key, node);
}

export async function discoverContentV3Folders(root: string): Promise<ContentV3FolderIndex> {
  return (await scanContentV3Folders(root)).index;
}

/** What a scan read: each manifest file and each listed folder, with the stamp it had just before the read. */
type ScanStamps = Map<string, string>;
const stampOf = (stat: { mtimeMs: number; size: number; isDirectory(): boolean }) =>
  stat.isDirectory() ? `d:${stat.mtimeMs}` : `f:${stat.mtimeMs}:${stat.size}`;
const statStamp = (file: string) => fs.stat(file).then(stampOf, () => "missing");

const scans = new Map<string, Promise<{ index: ContentV3FolderIndex; stamps: ScanStamps }>>();

/**
 * The folder index of a content-v3 root, scanned once and reused while nothing it was built from changed.
 * Reuse checks every listed folder and manifest with one parallel stat each: a folder's time moves when a
 * folder or manifest is added, removed or renamed in it, and a manifest's when it is written. Question,
 * asset and publish-state files never touch a listed folder, so saving them keeps the index.
 */
export async function cachedContentV3Folders(root: string): Promise<ContentV3FolderIndex> {
  const cached = scans.get(root);
  const previous = cached && await cached.catch(() => undefined);
  if (previous) {
    const entries = [...previous.stamps];
    const current = await Promise.all(entries.map(([file]) => statStamp(file)));
    if (entries.every(([, stamp], position) => current[position] === stamp)) return previous.index;
  }
  const scan = scanContentV3Folders(root);
  scans.set(root, scan);
  scan.catch(() => { if (scans.get(root) === scan) scans.delete(root); });
  return (await scan).index;
}

async function scanContentV3Folders(root: string): Promise<{ index: ContentV3FolderIndex; stamps: ScanStamps }> {
  const index: ContentV3FolderIndex = { root, topics: new Map(), quizzes: new Map() };
  const stamps: ScanStamps = new Map();
  async function walk(directory: string, parentTopicId?: string): Promise<void> {
    const manifestPath = path.join(directory, "manifest.json");
    const topicPath = path.join(directory, "topic.json");
    const quizPath = path.join(directory, "quiz.json");
    let currentParent = parentTopicId;
    if (await exists(manifestPath)) {
      stamps.set(manifestPath, await statStamp(manifestPath));
      const manifest = contentV3FolderManifestSchema.parse(await read(manifestPath));
      const id = String(manifest.fields.id ?? "");
      if (!/^[a-z][a-z0-9_-]*$/.test(id)) throw new Error(`Invalid V3 ${manifest.type} ID in ${manifestPath}.`);
      const node = { id, type: manifest.type, directory, manifestPath, fields: manifest.fields,
        configuration: manifest.configuration, parentTopicId, legacy: false } satisfies ContentV3FolderNode;
      add(index, node);
      if (node.type === "quiz") return;
      currentParent = node.id;
    } else if (await exists(topicPath)) {
      stamps.set(topicPath, await statStamp(topicPath));
      const fields = await read(topicPath) as Record<string, unknown>;
      const id = String(fields.id ?? "");
      add(index, { id, type: "topic", directory, manifestPath: topicPath, fields, configuration: {}, parentTopicId, legacy: true });
      currentParent = id;
    } else if (await exists(quizPath)) {
      stamps.set(quizPath, await statStamp(quizPath));
      const fields = await read(quizPath) as Record<string, unknown>;
      const id = String(fields.id ?? "");
      const owner = String(fields.topicId ?? parentTopicId ?? "");
      add(index, { id, type: "quiz", directory, manifestPath: quizPath, fields, configuration: {}, parentTopicId: owner, legacy: true });
      return;
    }
    stamps.set(directory, await statStamp(directory));
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || ignored.has(entry.name)) continue;
      await walk(path.join(directory, entry.name), currentParent);
    }
  }
  await walk(root);
  return { index, stamps };
}

export async function readContentV3Node(node: ContentV3FolderNode) {
  return node.fields;
}

export async function writeContentV3Node(node: ContentV3FolderNode, fields: Record<string, unknown>) {
  if (node.legacy) {
    await fs.writeFile(node.manifestPath, `${JSON.stringify(fields, null, 2)}\n`);
    return;
  }
  const current = contentV3FolderManifestSchema.parse(await read(node.manifestPath));
  const next: ContentV3FolderManifest = { ...current, fields };
  await fs.writeFile(node.manifestPath, `${JSON.stringify(next, null, 2)}\n`);
}
