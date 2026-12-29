import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV3FolderManifestSchema } from "../../topics/domain/content-v3-folder-manifest.js";
import { contentV3FolderMetadataSchema } from "../../topics/domain/content-v3-folder-metadata.js";
import { assetContentType, assetReferences, compareQuestionFiles, hashedAssetName, playerQuestion, webpAssetName, type PlayerAsset, type QuizPlayerContent } from "../domain/player-payload.js";
import { isContextQuestion, withPublishedContexts } from "../../topics/domain/shared-context.js";
import { contentV3ExtraInlineBytes, contentV3InlineAssetBytes, contentV3Paths } from "../domain/content-v3-deploy.js";
import { webpRecipe, type WebpImages } from "./v3-webp-images.js";

type JsonRecord = Record<string, unknown>;

export interface LocalFolder {
  id: string;
  parentId: string | null;
  path: string;
  title: string;
  /** The Firestore document fields, without deployHash. */
  document: JsonRecord;
  deployHash: string;
  /** The folder's logo when it is uploaded separately (larger than the inline limit). */
  logo?: LocalQuizAsset;
}

/** An asset the quiz uses. `objectPath` is set for files uploaded separately, unset for images embedded in the JSON; the same goes for the WebP copy. */
export interface LocalQuizAsset { name: string; file: string; sha256: string; extension: string; bytes: number; objectPath?: string; webp?: { file: string; bytes: number; objectPath?: string } }

export interface LocalQuiz {
  id: string;
  folderId: string | null;
  path: string;
  directory: string;
  title: string;
  questionCount: number;
  /** Questions whose static and dynamic reviews are both done. Only fully reviewed quizzes go out with bulk deploys. */
  reviewedCount: number;
  contentBytes: number;
  contentHash: string;
  /** The content hashes with images stored in earlier ways: one is the deployed hash when only that storage changed. */
  earlierHashes: string[];
  missingAssets: string[];
  document: JsonRecord;
  deployHash: string;
}

type ImageLayout = "current" | "originals" | "separate-webp";

export interface LocalCatalog { folders: LocalFolder[]; quizzes: LocalQuiz[]; problems: string[] }

export interface BuiltQuiz { content: Buffer; contentHash: string; earlierHashes: string[]; assets: LocalQuizAsset[]; questionCount: number; reviewedCount: number; missingAssets: string[] }

/** Folders that hold a quiz's or topic's own files, never child folders. */
const ownFiles = new Set(["assets", "questions", "resources", "source-extract", "source-bundles", "icons", "node_modules"]);
const hash = (value: string | Buffer, length = 24) => createHash("sha256").update(value).digest("hex").slice(0, length);
const exists = (file: string) => fs.access(file).then(() => true, () => false);
const readJson = async (file: string) => JSON.parse(await fs.readFile(file, "utf8")) as JsonRecord;
/** The quiz's shared helper code: the only part of its manifest that goes into the player JSON. */
const sharedCodeOf = (node: Node) => String(node?.fields.sharedCode ?? "");
/** Quizzes checked at the same time: each check reads many small files, so one at a time is mostly waiting. */
const parallelQuizzes = 8;
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "folder";

export function localizedTitle(fields: JsonRecord, fallback: string): string {
  const title = fields.title;
  if (typeof title === "string" && title.trim()) return title.trim();
  if (title && typeof title === "object") {
    const value = (title as JsonRecord).en ?? (title as JsonRecord).vi;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return fallback;
}

/** A local backup folder, such as "SEAMO (BACKUP)", which Sync leaves out. */
export const isBackupFolder = (name: string) => /\(backup\)\s*$/i.test(name);

type Node = { type: "topic" | "quiz"; fields: JsonRecord; configuration: JsonRecord } | null;

async function folderNode(directory: string): Promise<Node> {
  const manifest = path.join(directory, "manifest.json");
  if (await exists(manifest)) {
    const parsed = contentV3FolderManifestSchema.parse(await readJson(manifest));
    return { type: parsed.type, fields: parsed.fields, configuration: parsed.configuration };
  }
  if (await exists(path.join(directory, "topic.json"))) return { type: "topic", fields: await readJson(path.join(directory, "topic.json")), configuration: {} };
  if (await exists(path.join(directory, "quiz.json"))) return { type: "quiz", fields: await readJson(path.join(directory, "quiz.json")), configuration: {} };
  return null;
}

/**
 * Reads the folder tree under content-v3. A folder with a topic manifest keeps its manifest ID and metadata; a plain
 * folder (such as a contest family without a manifest yet) becomes a folder named after its path. `quizzes/`
 * containers are transparent. Quiz content is not read here; see `QuizContentCache`. `quizContent` runs for several
 * quizzes at a time, in no fixed order; the catalog keeps the folder order.
 */
export async function scanContentV3Tree(root: string, quizContent: (directory: string, quizId: string, sharedCode: string) => Promise<BuiltQuizSummary>): Promise<LocalCatalog> {
  const catalog: LocalCatalog = { folders: [], quizzes: [], problems: [] };
  const folderIds = new Set<string>();
  const quizIds = new Map<string, string>();
  const found: Array<{ id: string; folderId: string | null; relative: string; directory: string; name: string; node: NonNullable<Node> }> = [];
  async function walk(directory: string, parentId: string | null): Promise<void> {
    const relative = path.relative(root, directory).split(path.sep).join("/");
    const name = path.basename(directory);
    let node: Node = null;
    try { node = relative ? await folderNode(directory) : null; }
    catch (cause) { catalog.problems.push(`${relative}: ${cause instanceof Error ? cause.message : String(cause)}`); return; }
    let childParent = parentId;
    if (node?.type === "quiz") {
      const id = String(node.fields.id ?? "");
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) { catalog.problems.push(`${relative}: the quiz has no valid ID.`); return; }
      if (quizIds.has(id)) { catalog.problems.push(`${relative}: quiz ID “${id}” is also used by ${quizIds.get(id)}.`); return; }
      quizIds.set(id, relative);
      found.push({ id, folderId: parentId, relative, directory, name, node });
      return;
    }
    if (relative && name !== "quizzes") {
      const id = node ? String(node.fields.id ?? "") : slug(relative);
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || folderIds.has(id)) {
        catalog.problems.push(`${relative}: folder ID “${id}” is missing or used twice.`);
        return;
      }
      folderIds.add(id);
      const document: JsonRecord = {
        id, parentId, path: relative, access: "public",
        fields: node?.fields ?? { title: name }, configuration: node?.configuration ?? {},
      };
      let logo: LocalQuizAsset | undefined;
      try {
        const metadata = contentV3FolderMetadataSchema.parse(node?.configuration?.folder ?? {});
        if (metadata.logo) {
          const file = path.join(directory, metadata.logo);
          const data = await fs.readFile(file);
          const sha256 = hash(data, 32);
          const extension = path.extname(metadata.logo).toLowerCase();
          const contentType = assetContentType(extension);
          // Small logos go inside the document; larger ones to Storage under a content-hashed name.
          if (data.byteLength <= contentV3InlineAssetBytes) document.logo = { dataUri: `data:${contentType};base64,${data.toString("base64")}`, contentType, bytes: data.byteLength };
          else {
            logo = { name: metadata.logo, file, sha256, extension, bytes: data.byteLength, objectPath: contentV3Paths.folderAsset(id, hashedAssetName(metadata.logo, sha256)) };
            document.logo = { path: logo.objectPath, contentType, bytes: data.byteLength };
          }
        }
      } catch (cause) { catalog.problems.push(`${relative}: folder information: ${cause instanceof Error ? cause.message : String(cause)}`); }
      catalog.folders.push({ id, parentId, path: relative, title: localizedTitle(node?.fields ?? {}, name), document, deployHash: hash(JSON.stringify(document)), ...(logo ? { logo } : {}) });
      childParent = id;
    }
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    // Folders named "… (BACKUP)" are local backups: Tools shows them, Sync never deploys them.
    const children = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !ownFiles.has(entry.name) && !isBackupFolder(entry.name))
      .map((entry) => entry.name).sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
    for (const child of children) await walk(path.join(directory, child), childParent);
  }
  await walk(root, null);
  const summaries = new Array<BuiltQuizSummary>(found.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallelQuizzes, found.length) }, async () => {
    while (next < found.length) {
      const index = next++;
      const quiz = found[index];
      summaries[index] = await quizContent(quiz.directory, quiz.id, sharedCodeOf(quiz.node));
    }
  }));
  catalog.quizzes = found.map(({ id, folderId, relative, directory, name, node }, index): LocalQuiz => {
    const summary = summaries[index];
    const document: JsonRecord = {
      id, folderId, path: relative, access: "public",
      fields: node.fields, configuration: node.configuration,
      questionCount: summary.questionCount, contentHash: summary.contentHash, contentBytes: summary.contentBytes,
      contentPath: contentV3Paths.quizContent(id, summary.contentHash),
    };
    return {
      id, folderId, path: relative, directory, title: localizedTitle(node.fields, name),
      questionCount: summary.questionCount, contentBytes: summary.contentBytes, contentHash: summary.contentHash, earlierHashes: summary.earlierHashes,
      reviewedCount: summary.reviewedCount, missingAssets: summary.missingAssets, document, deployHash: hash(JSON.stringify(document)),
    };
  });
  return catalog;
}

export type BuiltQuizSummary = Pick<BuiltQuiz, "contentHash" | "earlierHashes" | "questionCount" | "reviewedCount" | "missingAssets"> & { contentBytes: number };

/** The Quizzes page's rule: a question's static and dynamic reviews fall back to its status when not recorded. */
function fullyReviewed(question: JsonRecord) {
  const stages = (question.reviewStages ?? {}) as { static?: boolean; dynamic?: boolean };
  const reviewed = question.status === "reviewed";
  return (stages.static ?? reviewed) && (stages.dynamic ?? reviewed);
}

/**
 * Builds the player JSON of a quiz and finds its asset files. Reads every question file of the quiz. With `webpImages`,
 * PNG files also get a WebP copy, embedded when small; without it, as in local previews, only the originals are used.
 */
export async function buildQuizContent(directory: string, quizId: string, webpImages?: WebpImages): Promise<BuiltQuiz> {
  const questionDirectory = path.join(directory, "questions");
  const files = (await fs.readdir(questionDirectory).catch(() => [])).filter((file) => file.endsWith(".json"));
  const stored = await Promise.all(files.map(async (file) => {
    const question = await readJson(path.join(questionDirectory, file));
    return { file, order: Number(question.order ?? 0), raw: question };
  }));
  // Questions marked "Ignore when syncing" stay local; the others keep their own order and number.
  const read = stored.filter((item) => item.raw.syncIgnored !== true).sort(compareQuestionFiles);
  // Context questions are not player questions: each question that uses one carries a copy (see shared-context.ts).
  const published = withPublishedContexts(read.map((item) => ({ ...item.raw, id: String(item.raw.id), order: item.order }) as JsonRecord & {
    id: string; order: number; kind?: string; contextRef?: string;
  }));
  const loaded = read.filter((item) => !isContextQuestion(item.raw)).map((item, index) => ({
    question: playerQuestion(published[index]),
    reviewed: fullyReviewed(item.raw),
  }));
  const questions = loaded.map((item) => item.question);
  const assets: LocalQuizAsset[] = [];
  const webpObjectPath = (asset: LocalQuizAsset) => contentV3Paths.asset(quizId, webpAssetName(asset.name, asset.sha256, webpRecipe));
  const missingAssets: string[] = [];
  /** Embedded images: originals and WebP copies, by asset name. */
  const inlined = new Map<string, string>();
  const inlinedWebp = new Map<string, string>();
  const assetDirectories = [path.join(directory, "assets"), path.join(path.dirname(directory), "assets"), path.join(path.dirname(path.dirname(directory)), "assets")];
  for (const name of assetReferences(questions)) {
    const file = await firstExisting(assetDirectories.map((folder) => path.join(folder, name)));
    if (!file) { missingAssets.push(name); continue; }
    const data = await fs.readFile(file);
    const sha256 = hash(data, 32);
    const inline = data.byteLength <= contentV3InlineAssetBytes;
    const webp = path.extname(name).toLowerCase() === ".png" ? await webpImages?.get(data, sha256) : null;
    assets.push({
      name, file, sha256, extension: path.extname(name).toLowerCase(), bytes: data.byteLength,
      ...(inline && !webp ? {} : { objectPath: contentV3Paths.asset(quizId, hashedAssetName(name, sha256)) }),
      ...(webp ? { webp: { ...webp } } : {}),
    });
    if (inline) inlined.set(name, `data:${assetContentType(path.extname(name))};base64,${data.toString("base64")}`);
  }
  let extraInlineBytes = 0;
  for (const asset of [...assets].sort((left, right) => (left.webp?.bytes ?? 0) - (right.webp?.bytes ?? 0) || (left.name < right.name ? -1 : 1))) {
    if (!asset.webp) continue;
    const extra = inlined.has(asset.name) ? 0 : asset.webp.bytes;
    if (asset.webp.bytes <= contentV3InlineAssetBytes && extraInlineBytes + extra <= contentV3ExtraInlineBytes) {
      extraInlineBytes += extra;
      inlinedWebp.set(asset.name, `data:image/webp;base64,${(await fs.readFile(asset.webp.file)).toString("base64")}`);
    } else asset.webp.objectPath = webpObjectPath(asset);
  }
  const sharedCode = sharedCodeOf(await folderNode(directory));
  /** `originals`: before WebP copies; `separate-webp`: WebP copies of separate files only, never embedded. */
  const playerAsset = (asset: LocalQuizAsset, layout: ImageLayout): PlayerAsset => {
    const contentType = assetContentType(asset.extension);
    const embedded = inlined.get(asset.name);
    if (embedded && (layout !== "current" || !asset.webp)) return { dataUri: embedded, contentType, bytes: asset.bytes };
    const file = { path: contentV3Paths.asset(quizId, hashedAssetName(asset.name, asset.sha256)), contentType, bytes: asset.bytes };
    if (!asset.webp || layout === "originals") return file;
    const webpDataUri = layout === "current" ? inlinedWebp.get(asset.name) : undefined;
    return webpDataUri ? { ...file, webpDataUri } : { ...file, webpPath: webpObjectPath(asset) };
  };
  const payload = (layout: ImageLayout): QuizPlayerContent => ({
    schemaVersion: 1,
    quizId,
    questions,
    ...(sharedCode.trim() ? { sharedCode } : {}),
    assets: Object.fromEntries(assets.map((asset) => [asset.name, playerAsset(asset, layout)])),
  });
  const content = Buffer.from(JSON.stringify(payload("current")));
  return { content, contentHash: hash(content, 20), earlierHashes: (["originals", "separate-webp"] as const).map((layout) => hash(JSON.stringify(payload(layout)), 20)), assets, questionCount: questions.length, reviewedCount: loaded.filter((item) => item.reviewed).length, missingAssets };
}

async function firstExisting(files: string[]) {
  for (const file of files) if (await exists(file)) return file;
  return null;
}
