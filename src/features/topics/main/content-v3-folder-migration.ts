import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { folderManifest } from "../domain/content-v3-folder-manifest.js";
import { discoverContentV3Folders } from "../repository/content-v3-folder-discovery.js";

export interface ContentV3FolderMigrationPlan {
  required: boolean;
  topicCount: number;
  quizCount: number;
  bundleCount: number;
  actions: string[];
}

export interface ContentV3FolderMigrationResult extends ContentV3FolderMigrationPlan {
  backupPath: string;
  completedAt: string;
}

const read = async (file: string) => JSON.parse(await fs.readFile(file, "utf8"));
const write = (file: string, value: unknown) => fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
const exists = (file: string) => fs.access(file).then(() => true, () => false);
const directories = async (directory: string) => (await fs.readdir(directory, { withFileTypes: true }).catch(() => []))
  .filter(entry => entry.isDirectory() && !entry.name.startsWith(".")).map(entry => entry.name).sort();
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "topic";

function defaultTopicFields(id: string, title: string, order: number) {
  return {
    schemaVersion: 2, id, type: "competition", title: { en: title, vi: title }, description: "",
    subject: "general", subjects: [], grades: [], rounds: [], gradeGroups: [], supportedLanguages: ["en", "vi"],
    status: "draft", order,
  };
}

export async function planContentV3FolderMigration(repositoryRoot: string): Promise<ContentV3FolderMigrationPlan> {
  const root = path.join(repositoryRoot, "content-v3");
  const actions: string[] = [];
  let topicCount = 0, quizCount = 0, bundleCount = 0;
  for (const family of await directories(root)) {
    const familyDirectory = path.join(root, family);
    if (!await exists(path.join(familyDirectory, "manifest.json"))) actions.push(`Create topic manifest for ${family}`);
    for (const topic of await directories(familyDirectory)) {
      const topicDirectory = path.join(familyDirectory, topic);
      if (await exists(path.join(topicDirectory, "topic.json"))) {
        topicCount += 1;
        actions.push(`Convert ${family}/${topic}/topic.json`);
        for (const quiz of await directories(path.join(topicDirectory, "quizzes"))) {
          quizCount += 1;
          actions.push(`Move ${family}/${topic}/quizzes/${quiz} to ${family}/${topic}/${quiz}`);
        }
      }
    }
    for (const bundle of await directories(path.join(familyDirectory, "source-bundles"))) {
      bundleCount += 1;
      actions.push(`Convert source bundle ${family}/${bundle} to a nested topic`);
    }
  }
  return { required: actions.length > 0, topicCount, quizCount, bundleCount, actions };
}

async function rewriteBundleReferences(root: string) {
  async function walk(directory: string): Promise<void> {
    for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.name === "source-bundle.json") {
        const value = await read(target) as Record<string, unknown>;
        if (typeof value.canonicalSource === "string")
          value.canonicalSource = value.canonicalSource.replace(/\/source-bundles\//, "/");
        await write(target, value);
      }
    }
  }
  await walk(root);
}

async function transform(root: string) {
  for (const [familyOrder, family] of (await directories(root)).entries()) {
    const familyDirectory = path.join(root, family);
    const familyManifest = path.join(familyDirectory, "manifest.json");
    if (!await exists(familyManifest))
      await write(familyManifest, folderManifest("topic", defaultTopicFields(slug(family), family, familyOrder)));
    for (const topic of await directories(familyDirectory)) {
      const topicDirectory = path.join(familyDirectory, topic);
      const topicFile = path.join(topicDirectory, "topic.json");
      if (!await exists(topicFile)) continue;
      await write(path.join(topicDirectory, "manifest.json"), folderManifest("topic", await read(topicFile)));
      const quizzesDirectory = path.join(topicDirectory, "quizzes");
      for (const quiz of await directories(quizzesDirectory)) {
        const source = path.join(quizzesDirectory, quiz);
        const destination = path.join(topicDirectory, quiz);
        if (await exists(destination)) throw new Error(`Cannot migrate ${source}; ${destination} already exists.`);
        const quizFields = await read(path.join(source, "quiz.json"));
        await write(path.join(source, "manifest.json"), folderManifest("quiz", quizFields));
        await fs.rm(path.join(source, "quiz.json"));
        await fs.rename(source, destination);
      }
      await fs.rm(quizzesDirectory, { recursive: true, force: true });
      await fs.rm(topicFile);
    }
    const bundlesDirectory = path.join(familyDirectory, "source-bundles");
    for (const [bundleOrder, bundle] of (await directories(bundlesDirectory)).entries()) {
      const source = path.join(bundlesDirectory, bundle);
      const destination = path.join(familyDirectory, bundle);
      if (await exists(destination)) throw new Error(`Cannot migrate bundle ${bundle}; the destination exists.`);
      const document = await read(path.join(source, "source-extract/document.json")).catch(() => ({}));
      const fields = defaultTopicFields(`${slug(family)}-${slug(bundle)}`, `${family} ${bundle}`, bundleOrder);
      const configuration = { source: { type: "pdf-bundle", file: "source.pdf", extraction: "source-extract/document.json",
        ...(document.source?.sha256 ? { sha256: document.source.sha256 } : {}) } };
      await write(path.join(source, "manifest.json"), folderManifest("topic", fields, configuration));
      await fs.rename(source, destination);
    }
    await fs.rm(bundlesDirectory, { recursive: true, force: true });
  }
  await rewriteBundleReferences(root);
  await discoverContentV3Folders(root);
}

export async function migrateContentV3FolderStructure(repositoryRoot: string, backupRoot: string): Promise<ContentV3FolderMigrationResult> {
  const plan = await planContentV3FolderMigration(repositoryRoot);
  if (!plan.required) return { ...plan, backupPath: "", completedAt: new Date().toISOString() };
  const source = path.join(repositoryRoot, "content-v3");
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
  const workspace = path.join(repositoryRoot, `.content-v3-folder-migration-${id}`);
  const backupPath = path.join(backupRoot, `content-v3-folder-migration-${id}`);
  await fs.cp(source, workspace, { recursive: true, errorOnExist: true });
  try {
    await transform(workspace);
    await fs.mkdir(backupRoot, { recursive: true });
    await fs.cp(source, backupPath, { recursive: true, errorOnExist: true });
    const sourceHash = createHash("sha256").update(JSON.stringify((await directories(source)))).digest("hex");
    await write(path.join(backupPath, "migration-backup.json"), { schemaVersion: 1, source, sourceHash, createdAt: new Date().toISOString(), plan });
    const previous = `${source}.pre-folder-migration-${id}`;
    await fs.rename(source, previous);
    try { await fs.rename(workspace, source); }
    catch (error) { await fs.rename(previous, source); throw error; }
    await fs.rm(previous, { recursive: true, force: true });
    return { ...plan, backupPath, completedAt: new Date().toISOString() };
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
}
