import { promises as fs } from "node:fs";
import { contentV3FolderMetadataSchema, type ContentV3FolderMetadata, type ContentV3FolderMetadataInput } from "../domain/content-v3-folder-metadata.js";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, nativeImage, shell, type IpcMain } from "electron";
import {
  loadContentV2Quiz,
  contentQuizDirectory,
  loadContentV2Topic,
  reconcileContentV2GuestPreview,
  saveContentV2Question,
  saveContentV2Quiz,
  saveContentV2Topic,
  createContentV2ContextQuestion,
  assertContextQuestionUnused,
} from "../repository/content-v2-repository.js";
import { saveQuizNormalization } from "../repository/content-v3-quiz-normalization.js";
import { reviewAllContentV2Questions } from "../repository/content-v2-question-review.js";
import { parseMarketplaceTopicState } from "./marketplace-sync.js";
import { applyMarketplaceAccessManagement, setContentV2MarketplaceState } from "./content-v2-marketplace-batch.js";
import { contentTopicsRoot, withContentDataset } from "../repository/content-source.js";
import { formatImageAssetReference, parseImageAssetReference, stripQuestionAssetDimensions } from "../../../shared/domain/image-asset-reference.js";
import { addQuizAssetFromSourceExtract, ensureQuizSourceExtraction, readQuizSourceExtractImage, replaceQuizAssetFromSourceExtract, resolveQuizSourcePdfPath } from "./pdf-source-extraction.js";
import { sourceImageDisplaySize } from "./source-image-size.js";
import { ensurePdfSourceBundleTopic, loadPdfSourceBundle } from "./pdf-source-bundle.js";
import { planQuizExamSplit, splitQuizByExam } from "./quiz-exam-split.js";
import { migrateContentV3FolderStructure, planContentV3FolderMigration } from "./content-v3-folder-migration.js";
import { contentV2TopicSchema } from "../domain/content-v2.js";
import { folderManifest } from "../domain/content-v3-folder-manifest.js";
import { contentV3FolderKind } from "../repository/content-v3-folder-kind.js";
import { listContentV3FolderChildren } from "../repository/content-v3-folder-children.js";
import { moveContentV3Quiz } from "../repository/content-v3-quiz-move.js";
import { contentV3FolderManifestSchema } from "../domain/content-v3-folder-manifest.js";
import { isContentV3FolderName } from "../domain/content-v3-folders.js";

interface Dependencies { repositoryRoot(): Promise<string> }
const idPattern = /^[a-z][a-z0-9_-]*$/;

function contentV3RelativePath(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`Invalid ${label}.`);
  const segments = value.split("/").filter(Boolean);
  if (!segments.every(isContentV3FolderName)) throw new Error(`Invalid ${label}.`);
  return segments.join(path.sep);
}

function folderId(value: string): string {
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[Đđ]/g, character => character === "Đ" ? "D" : "d")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(normalized) ? normalized : `folder-${normalized || "new"}`;
}

function validId(value: unknown, label: string): string {
  if (typeof value !== "string" || !idPattern.test(value)) throw new Error(`Invalid ${label}.`);
  return value;
}

export function registerContentV2CrudIpc(ipcMain: IpcMain, { repositoryRoot }: Dependencies): void {
  const sourcePdfPath = (manifestPathValue: unknown) =>
    repositoryRoot().then((root) => resolveQuizSourcePdfPath(root, manifestPathValue));

  ipcMain.handle("content-v3:folders:migration:preview", async () =>
    planContentV3FolderMigration(await repositoryRoot()));

  ipcMain.handle("content-v3:folders:migration:run", async () =>
    migrateContentV3FolderStructure(await repositoryRoot(), path.join(app.getPath("userData"), "backups")));

  ipcMain.handle("content-v3:topic:create", async (_event, parentPathValue: unknown, topicValue: unknown) => {
    const parentPath = typeof parentPathValue === "string"
      ? parentPathValue.split("/").filter(Boolean).map(segment => validId(segment, "folder path")).join(path.sep)
      : "";
    const topic = contentV2TopicSchema.parse(topicValue);
    const root = path.join(await repositoryRoot(), "content-v3");
    const parent = path.resolve(root, parentPath);
    const relativeParent = path.relative(root, parent);
    if (relativeParent.startsWith("..") || path.isAbsolute(relativeParent)) throw new Error("Invalid destination folder.");
    const destination = path.join(parent, topic.id);
    await fs.access(parent).catch(() => { throw new Error("The destination folder no longer exists."); });
    await fs.mkdir(destination, { recursive: false });
    try {
      await fs.writeFile(path.join(destination, "manifest.json"), `${JSON.stringify(folderManifest("topic", topic), null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      await fs.rm(destination, { recursive: true, force: true });
      throw error;
    }
  });

  ipcMain.handle("content-v3:folder:show", async (_event, relativePathValue: unknown) => {
    if (typeof relativePathValue !== "string") throw new Error("Invalid folder path.");
    const segments = relativePathValue.split("/").filter(Boolean);
    if (!segments.every(isContentV3FolderName)) throw new Error("Invalid folder path.");
    const root = path.join(await repositoryRoot(), "content-v3");
    const directory = path.resolve(root, ...segments);
    const relative = path.relative(root, directory);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The selected folder is outside content-v3.");
    const stats = await fs.stat(directory).catch(() => undefined);
    if (!stats?.isDirectory()) throw new Error("The selected folder no longer exists.");
    const error = await shell.openPath(directory);
    if (error) throw new Error(error);
  });

  ipcMain.handle("content-v3:folder:children", async (_event, relativePathValue: unknown) => {
    const relativePath = contentV3RelativePath(relativePathValue, "folder path");
    const root = path.join(await repositoryRoot(), "content-v3");
    const directory = path.resolve(root, relativePath);
    const relative = path.relative(root, directory);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The selected folder is outside content-v3.");
    return listContentV3FolderChildren(root, directory);
  });

  ipcMain.handle("content-v3:folder:create", async (_event, parentPathValue: unknown, nameValue: unknown) => {
    const parentPath = contentV3RelativePath(parentPathValue, "folder path");
    if (typeof nameValue !== "string" || !nameValue.trim()) throw new Error("Enter a folder name.");
    const root = path.join(await repositoryRoot(), "content-v3");
    const parent = path.resolve(root, parentPath);
    if (await contentV3FolderKind(parent) !== "topic") throw new Error("The destination must be a topic folder.");
    const base = folderId(nameValue.trim());
    let id = base;
    for (let suffix = 2; await fs.access(path.join(parent, id)).then(() => true, () => false); suffix += 1) id = `${base}-${suffix}`;
    const directory = path.join(parent, id);
    await fs.mkdir(directory);
    const topic = contentV2TopicSchema.parse({
      schemaVersion: 2, id, type: "competition", title: { en: nameValue.trim(), vi: nameValue.trim() },
      description: "", subjects: [], grades: [], supportedLanguages: ["en", "vi"],
      status: "draft", order: 0, subject: "mathematics", rounds: [], gradeGroups: [],
    });
    await fs.writeFile(path.join(directory, "manifest.json"), `${JSON.stringify(folderManifest("topic", topic), null, 2)}\n`);
    return { path: path.relative(root, directory).split(path.sep).join("/"), label: nameValue.trim(), hasChildren: false, acceptsQuizzes: true };
  });

  ipcMain.handle("content-v3:folder-info:save", async (_event, relativePathValue: unknown, infoValue: unknown) => {
    const relativePath = contentV3RelativePath(relativePathValue, "folder path");
    if (!relativePath) throw new Error("The V3 root cannot be edited.");
    const info = infoValue as { name?: { en?: unknown; vi?: unknown }; description?: { en?: unknown; vi?: unknown }; subjects?: unknown; grades?: unknown; folder?: ContentV3FolderMetadataInput };
    const { en: nameEn, vi: nameVi } = info?.name ?? {};
    const { en: descriptionEn, vi: descriptionVi } = info?.description ?? {};
    if (typeof nameEn !== "string" || !nameEn.trim() || typeof nameVi !== "string" || !nameVi.trim()) throw new Error("Enter a name in both languages.");
    if (typeof descriptionEn !== "string" || typeof descriptionVi !== "string" || !Array.isArray(info.subjects) || !info.subjects.every(value => typeof value === "string")
      || !Array.isArray(info.grades) || !info.grades.every(value => Number.isInteger(value))) throw new Error("Invalid folder information.");
    const root = path.join(await repositoryRoot(), "content-v3");
    const directory = path.resolve(root, relativePath);
    const bounded = path.relative(root, directory);
    if (bounded.startsWith("..") || path.isAbsolute(bounded) || await contentV3FolderKind(directory) !== "topic")
      throw new Error("Only a topic folder can be edited.");
    const manifestPath = path.join(directory, "manifest.json");
    const topicPath = path.join(directory, "topic.json");
    const existingManifest = await fs.readFile(manifestPath, "utf8").then(JSON.parse).catch(() => null);
    const existingTopic = existingManifest
      ? contentV3FolderManifestSchema.parse(existingManifest).fields
      : await fs.readFile(topicPath, "utf8").then(JSON.parse).catch(() => null);
    const base = existingTopic ?? {
      schemaVersion: 2, id: folderId(path.basename(directory)), type: "competition", supportedLanguages: ["en", "vi"],
      status: "draft", order: 0, subject: "mathematics", rounds: [], gradeGroups: [],
    };
    const topic = contentV2TopicSchema.parse({
      ...base,
      title: { en: nameEn.trim(), vi: nameVi.trim() },
      description: { en: descriptionEn.trim(), vi: descriptionVi.trim() },
      subjects: info.subjects,
      grades: info.grades,
      ...(base.type === "competition" ? { subject: info.subjects[0] ?? base.subject ?? "mathematics" } : {}),
    });
    const manifest = existingManifest ? contentV3FolderManifestSchema.parse(existingManifest) : null;
    const configuration = { ...(manifest?.configuration ?? {}) };
    if (info.folder) {
      const folder = await saveFolderMetadata(directory, info.folder, contentV3FolderMetadataSchema.parse(configuration.folder ?? {}));
      if (folder) configuration.folder = folder; else delete configuration.folder;
    }
    if (manifest) await fs.writeFile(manifestPath, `${JSON.stringify({ ...manifest, fields: topic, configuration }, null, 2)}\n`);
    else if (existingTopic && !configuration.folder) await fs.writeFile(topicPath, `${JSON.stringify(topic, null, 2)}\n`);
    else {
      // Folder information lives in the manifest's configuration, so a legacy topic.json becomes a manifest.
      await fs.writeFile(manifestPath, `${JSON.stringify(folderManifest("topic", topic, configuration), null, 2)}\n`, { flag: "wx" });
      if (existingTopic) await fs.rm(topicPath, { force: true });
    }
  });

  ipcMain.handle("content-v3:folder-info:get", async (_event, relativePathValue: unknown): Promise<ContentV3FolderMetadataInput> => {
    const relativePath = contentV3RelativePath(relativePathValue, "folder path");
    const root = path.join(await repositoryRoot(), "content-v3");
    const directory = path.resolve(root, relativePath);
    const bounded = path.relative(root, directory);
    if (!relativePath || bounded.startsWith("..") || path.isAbsolute(bounded)) throw new Error("Invalid folder path.");
    const manifest = await fs.readFile(path.join(directory, "manifest.json"), "utf8").then((text) => contentV3FolderManifestSchema.parse(JSON.parse(text)), () => null);
    const folder = contentV3FolderMetadataSchema.parse(manifest?.configuration.folder ?? {});
    const logo = folder.logo
      ? await fs.readFile(path.join(directory, folder.logo)).then((data) => `data:${imageType(folder.logo!)};base64,${data.toString("base64")}`, () => null)
      : null;
    return { kind: folder.kind, logo, rules: folder.rules ?? "", website: folder.website ?? "" };
  });

  ipcMain.handle("content-v3:topic:move", async (_event, topicPathValue: unknown, destinationPathValue: unknown) => {
    const topicPath = contentV3RelativePath(topicPathValue, "topic path");
    const destinationPath = contentV3RelativePath(destinationPathValue, "destination path");
    const root = path.join(await repositoryRoot(), "content-v3");
    const source = path.resolve(root, topicPath);
    const destinationParent = path.resolve(root, destinationPath);
    for (const candidate of [source, destinationParent]) {
      const relative = path.relative(root, candidate);
      if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The selected folder is outside content-v3.");
    }
    if (!topicPath || destinationParent === source || destinationParent.startsWith(`${source}${path.sep}`))
      throw new Error("A topic cannot be moved into itself or one of its descendants.");
    if (await contentV3FolderKind(source) !== "topic") throw new Error("Only a topic folder can be moved.");
    if (destinationPath && await contentV3FolderKind(destinationParent) !== "topic")
      throw new Error("The destination must be a topic folder.");
    const destination = path.join(destinationParent, path.basename(source));
    await fs.access(destination).then(
      () => { throw new Error("The destination already contains a folder with this name."); },
      error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; },
    );
    await fs.rename(source, destination);
    return path.relative(root, destination).split(path.sep).join("/");
  });

  ipcMain.handle("content-v3:topic:trash", async (_event, topicPathValue: unknown) => {
    const topicPath = contentV3RelativePath(topicPathValue, "topic path");
    if (!topicPath) throw new Error("The V3 root cannot be deleted.");
    const root = path.join(await repositoryRoot(), "content-v3");
    const directory = path.resolve(root, topicPath);
    const relative = path.relative(root, directory);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid topic path.");
    if (await contentV3FolderKind(directory) !== "topic") throw new Error("Only a topic folder can be deleted.");
    await shell.trashItem(directory);
  });

  ipcMain.handle("content-v3:quiz:move", async (_event, topicPathValue: unknown, quizIdValue: unknown, destinationPathValue: unknown) => {
    const topicPath = contentV3RelativePath(topicPathValue, "topic path").split(path.sep).join("/");
    const quizId = validId(quizIdValue, "quiz ID");
    const destinationPath = contentV3RelativePath(destinationPathValue, "destination path").split(path.sep).join("/");
    return moveContentV3Quiz(path.join(await repositoryRoot(), "content-v3"), topicPath, quizId, destinationPath);
  });

  ipcMain.handle("content-v2:source:open", async (_event, srcValue: unknown, ownerPathValue: unknown) => {
    if (typeof srcValue !== "string" || !srcValue.trim() || srcValue.length > 8192)
      throw new Error("Invalid content source.");
    if (typeof ownerPathValue !== "string" || !path.isAbsolute(ownerPathValue))
      throw new Error("Invalid content file path.");
    const root = await repositoryRoot();
    const ownerRelative = path.relative(root, ownerPathValue);
    if (ownerRelative.startsWith("..") || path.isAbsolute(ownerRelative))
      throw new Error("Content file is outside the selected repository.");
    const src = srcValue.trim();
    let parsed: URL | undefined;
    try { parsed = new URL(src); } catch { /* Local filesystem path. */ }
    if (parsed?.protocol === "http:" || parsed?.protocol === "https:") {
      await shell.openExternal(parsed.toString());
      return;
    }
    if (parsed && parsed.protocol !== "file:")
      throw new Error(`Unsupported source protocol “${parsed.protocol}”.`);
    const sourcePath = parsed
      ? fileURLToPath(parsed)
      : path.isAbsolute(src) ? path.normalize(src) : path.resolve(path.dirname(ownerPathValue), src);
    await fs.access(sourcePath).catch(() => { throw new Error(`Source file does not exist: ${sourcePath}`); });
    const error = await shell.openPath(sourcePath);
    if (error) throw new Error(error);
  });

  ipcMain.handle("content-v2:quiz:source-pdf:open", async (_event, manifestPathValue: unknown) => {
    const sourcePdf = await sourcePdfPath(manifestPathValue);
    const error = await shell.openPath(sourcePdf);
    if (error) throw new Error(error);
  });

  ipcMain.handle("content-v2:quiz:source-pdf:read", async (_event, manifestPathValue: unknown) => {
    const sourcePdf = await sourcePdfPath(manifestPathValue);
    const data = await fs.readFile(sourcePdf);
    if (data.length < 5 || data.subarray(0, 5).toString("ascii") !== "%PDF-")
      throw new Error("The quiz source PDF is invalid.");
    return new Uint8Array(data);
  });

  ipcMain.handle("content-v2:quiz:source-bundle:load", async (_event, manifestPathValue: unknown) =>
    loadPdfSourceBundle(await repositoryRoot(), manifestPathValue));

  ipcMain.handle("content-v2:quiz:source-bundle:ensure-topic", async (_event, manifestPathValue: unknown, sectionId: unknown) =>
    ensurePdfSourceBundleTopic(await repositoryRoot(), manifestPathValue, sectionId));

  ipcMain.handle("content-v2:quiz:exam-split:plan", async (_event, manifestPathValue: unknown) => {
    const { quizId, title, exams, reason } = await planQuizExamSplit(await repositoryRoot(), manifestPathValue);
    return { quizId, title, exams, ...(reason ? { reason } : {}) };
  });

  ipcMain.handle("content-v2:quiz:exam-split:run", async (_event, manifestPathValue: unknown) =>
    splitQuizByExam(await repositoryRoot(), manifestPathValue));

  ipcMain.handle("content-v2:quiz:source-extract:ensure", async (_event, manifestPathValue: unknown) =>
    ensureQuizSourceExtraction(await repositoryRoot(), manifestPathValue));

  ipcMain.handle("content-v2:quiz:picker-assets", async (_event, manifestPath: unknown) => {
    const root = await repositoryRoot();
    if (typeof manifestPath !== "string" || !path.isAbsolute(manifestPath)) throw new Error("Invalid quiz.");
    const relative = path.relative(root, manifestPath);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid quiz.");
    await fs.access(manifestPath);
    const assets = path.join(path.dirname(manifestPath), "assets");
    const images: Array<{ id: string; page: number; asset: string }> = [];
    const walk = async (directory: string): Promise<void> => {
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(file);
        else if (entry.isFile() && /\.(png|jpe?g|webp|gif|svg)$/i.test(entry.name)) {
          const name = path.relative(assets, file).split(path.sep).join("/");
          images.push({ id: name, page: 0, asset: `asset:${name}` });
        }
      }
    };
    await walk(assets);
    return images.sort((a, b) => a.id.localeCompare(b.id));
  });

  /**
   * The size an image was shown at in the source PDF, so a picked image keeps the PDF's
   * scale like the images imported with the quiz. Tried in order: the source extract (by
   * file content, since copied-* files are renamed), a sized reference already in the quiz,
   * then, for a crop rendered from the PDF page, its pixels at the extract's render DPI.
   */
  const pickerAssetDisplaySize = async (quizDirectory: string, name: string, bytes: Buffer, sha256: string) => {
    const document = await fs.readFile(path.join(quizDirectory, "source-extract", "document.json"), "utf8")
      .then(text => JSON.parse(text) as {
        extractor?: { renderDpi?: number; displayDpi?: number };
        pages?: Array<{ elements?: Array<Record<string, unknown>> }>;
      }).catch(() => null);
    const element = document?.pages?.flatMap(page => page.elements ?? [])
      .find(item => typeof item.displayWidth === "number" && typeof item.displayHeight === "number"
        && (item.sha256 === sha256 || (typeof item.asset === "string" && path.basename(item.asset) === name)));
    if (element) return { width: element.displayWidth as number, height: element.displayHeight as number };
    // A copied-* file is the same bytes as an asset the import named; that name says what it is.
    const assets = path.join(quizDirectory, "assets");
    let names = [name];
    if (name.startsWith("copied-")) {
      for (const entry of await fs.readdir(assets).catch(() => [] as string[])) {
        if (entry === name || entry.startsWith("copied-")) continue;
        const other = await fs.readFile(path.join(assets, entry)).catch(() => null);
        if (other && other.length === bytes.length && other.equals(bytes)) names = [entry, ...names];
      }
    }
    const questions = await fs.readdir(path.join(quizDirectory, "questions")).catch(() => [] as string[]);
    for (const file of questions.filter(entry => entry.endsWith(".json"))) {
      const text = await fs.readFile(path.join(quizDirectory, "questions", file), "utf8").catch(() => "");
      for (const candidate of names) {
        const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        for (const match of text.matchAll(new RegExp(`asset:${escaped}\\?[^"\\s)\\\\]+`, "g"))) {
          const parsed = parseImageAssetReference(match[0]);
          if (parsed?.customSize && parsed.width && parsed.height) return { width: parsed.width, height: parsed.height };
        }
      }
    }
    // Native PDF images are named page-NNN-image-NNN; other page-NNN-* assets are crops of the page render.
    const original = names[0];
    if (!document?.extractor || !/^page-\d+-/.test(original) || /^page-\d+-image-\d+\./.test(original)) return null;
    const size = nativeImage.createFromBuffer(bytes).getSize();
    if (!size.width || !size.height) return null;
    const scale = (document.extractor.displayDpi ?? 96) / (document.extractor.renderDpi ?? 600);
    return { width: size.width * scale, height: size.height * scale };
  };

  ipcMain.handle("content-v2:quiz:picker-asset:copy", async (_event, source: unknown, destination: unknown, reference: unknown) => {
    const root = await repositoryRoot();
    if (typeof source !== "string" || typeof destination !== "string" || typeof reference !== "string" || !reference.startsWith("asset:")) throw new Error("Invalid asset selection.");
    for (const file of [source, destination]) {
      const relative = path.relative(root, file);
      if (!path.isAbsolute(file) || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid quiz.");
      await fs.access(file);
    }
    const assets = path.join(path.dirname(source), "assets");
    const name = reference.slice(6).split("?")[0];
    const file = path.resolve(assets, name);
    const relative = path.relative(assets, file);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid asset.");
    const extension = path.extname(file).toLowerCase();
    const mime: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
    if (!mime[extension]) throw new Error("Unsupported image.");
    const bytes = await fs.readFile(file);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const filename = `copied-${sha256.slice(0, 20)}${extension}`;
    const displaySize = await sourceImageDisplaySize(root, source, `asset:${name}`, data => nativeImage.createFromBuffer(data).getSize())
      ?? await pickerAssetDisplaySize(path.dirname(source), name, bytes, sha256);
    // An image of this quiz is used as it is. Only one from another quiz is copied in, because a quiz
    // reads and publishes only its own assets folder.
    if (path.resolve(source) !== path.resolve(destination)) {
      const target = path.join(path.dirname(destination), "assets");
      await fs.mkdir(target, { recursive: true });
      await fs.writeFile(path.join(target, filename), bytes);
    }
    const sized = (assetPath: string) => displaySize
      ? formatImageAssetReference({ path: assetPath, ...displaySize, customSize: true })
      : `asset:${assetPath}`;
    return { reference: sized(path.resolve(source) === path.resolve(destination) ? name : filename), preview: `data:${mime[extension]};base64,${bytes.toString("base64")}` };
  });

  ipcMain.handle("content-v2:quiz:image-source-size", async (_event, manifestPath: unknown, reference: unknown) =>
    sourceImageDisplaySize(await repositoryRoot(), manifestPath, reference, bytes => nativeImage.createFromBuffer(bytes).getSize()));

  ipcMain.handle("content-v2:quiz:source-extract:image:read", async (_event, manifestPathValue: unknown, assetValue: unknown) =>
    readQuizSourceExtractImage(await repositoryRoot(), manifestPathValue, assetValue));

  ipcMain.handle("content-v2:quiz:source-extract:image:replace", async (_event, manifestPathValue: unknown, targetReference: unknown, assetValue: unknown, sourceManifestPath: unknown) =>
    replaceQuizAssetFromSourceExtract(await repositoryRoot(), manifestPathValue, targetReference, assetValue, sourceManifestPath));

  ipcMain.handle("content-v2:quiz:source-extract:image:add", async (_event, manifestPathValue: unknown, assetValue: unknown, sourceManifestPath: unknown) =>
    addQuizAssetFromSourceExtract(await repositoryRoot(), manifestPathValue, assetValue, sourceManifestPath));

  ipcMain.handle("content-v2:topic:save", async (_event, value: unknown, dataset: unknown) => {
    const root = await repositoryRoot();
    return withContentDataset(root, dataset, () => saveContentV2Topic(root, value));
  });

  ipcMain.handle("content-v2:marketplace-state:set", async (_event, target: unknown, ids: unknown, stateValue: unknown, topicIdValue: unknown) => {
    if (target !== "topics" && target !== "quizzes") throw new Error("Invalid marketplace batch target.");
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && idPattern.test(id)))
      throw new Error("Invalid marketplace batch IDs.");
    return setContentV2MarketplaceState({
      root: await repositoryRoot(),
      target,
      ids,
      state: parseMarketplaceTopicState(stateValue),
      ...(typeof topicIdValue === "string" ? { topicId: validId(topicIdValue, "topic ID") } : {}),
    });
  });

  ipcMain.handle("content-v2:marketplace-access:apply", async () =>
    applyMarketplaceAccessManagement(await repositoryRoot()));

  ipcMain.handle("content-v2:quiz:save", async (_event, topicIdValue: unknown, value: unknown, dataset: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const root = await repositoryRoot();
    const saved = await withContentDataset(root, dataset, async () =>
      saveContentV2Quiz(root, await loadContentV2Topic(root, topicId), value));
    if (dataset !== "v3") await reconcileContentV2GuestPreview(
      root, topicId, saved.marketplace?.preview === true ? saved.id : undefined,
    );
    return saved;
  });

  ipcMain.handle("content-v2:question:save", async (_event, topicIdValue: unknown, quizIdValue: unknown, value: unknown, dataset: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const root = await repositoryRoot();
    return withContentDataset(root, dataset, async () => {
    const [topic, quiz] = await Promise.all([
      loadContentV2Topic(root, topicId),
      loadContentV2Quiz(root, topicId, quizId),
    ]);
    const saved = await saveContentV2Question(
      root,
      topic,
      quiz,
      stripQuestionAssetDimensions(value),
    );
    if (dataset !== "v3") await reconcileContentV2GuestPreview(root, topicId);
    return saved;
    });
  });

  ipcMain.handle("content-v2:context-question:create", async (_event, topicIdValue: unknown, quizIdValue: unknown, beforeValue: unknown, dataset: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const beforeQuestionId = validId(beforeValue, "question ID");
    const root = await repositoryRoot();
    return withContentDataset(root, dataset, async () => {
      const [topic, quiz] = await Promise.all([loadContentV2Topic(root, topicId), loadContentV2Quiz(root, topicId, quizId)]);
      return createContentV2ContextQuestion(root, topic, quiz, beforeQuestionId);
    });
  });

  ipcMain.handle("content-v3:questions:save-normalization", async (_event, topicIdValue: unknown, quizIdValue: unknown, changes: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const root = await repositoryRoot();
    return withContentDataset(root, "v3", () =>
      saveQuizNormalization(root, topicId, quizId, changes, path.join(app.getPath("userData"), "backups")));
  });

  ipcMain.handle("content-v2:questions:review-all", async (_event, topicIdValue: unknown, quizIdValue: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const root = await repositoryRoot();
    const [topic, quiz] = await Promise.all([
      loadContentV2Topic(root, topicId),
      loadContentV2Quiz(root, topicId, quizId),
    ]);
    const result = await reviewAllContentV2Questions(root, topic, quiz);
    await reconcileContentV2GuestPreview(root, topicId);
    return { topicId, quizId, ...result };
  });

  ipcMain.handle("content-v2:topic:delete", async (_event, topicIdValue: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const directory = path.join(contentTopicsRoot(await repositoryRoot()), topicId);
    await fs.access(path.join(directory, "topic.json"));
    await shell.trashItem(directory);
    return { id: topicId };
  });

  ipcMain.handle("content-v2:quiz:delete", async (_event, topicIdValue: unknown, quizIdValue: unknown, dataset: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const root = await repositoryRoot();
    const directory = await withContentDataset(root, dataset, () => Promise.resolve(contentQuizDirectory(root, topicId, quizId)));
    await shell.trashItem(directory);
    if (dataset !== "v3") await reconcileContentV2GuestPreview(root, topicId);
    return { topicId, id: quizId };
  });

  ipcMain.handle("content-v2:question:delete", async (_event, topicIdValue: unknown, quizIdValue: unknown, questionIdValue: unknown) => {
    const topicId = validId(topicIdValue, "topic ID");
    const quizId = validId(quizIdValue, "quiz ID");
    const questionId = validId(questionIdValue, "question ID");
    const filePath = path.join(contentTopicsRoot(await repositoryRoot()), topicId, "quizzes", quizId, "questions", `${questionId}.json`);
    await fs.access(filePath);
    await assertContextQuestionUnused(await repositoryRoot(), topicId, quizId, questionId);
    await shell.trashItem(filePath);
    return { topicId, quizId, id: questionId };
  });
}

const imageTypes: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const imageType = (file: string) => imageTypes[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";

/**
 * Applies the folder information editor's extra fields: a new logo (data URI) replaces `logo.<ext>` in the folder,
 * null removes it. Returns what goes in the manifest's `configuration.folder`, or null when nothing is set.
 */
async function saveFolderMetadata(directory: string, input: ContentV3FolderMetadataInput, current: ContentV3FolderMetadata): Promise<ContentV3FolderMetadata | null> {
  if (input.kind !== "folder" && input.kind !== "contest") throw new Error("Invalid folder kind.");
  let logo = current.logo;
  if (input.logo === null || (input.logo && input.logo.startsWith("data:"))) {
    for (const name of await fs.readdir(directory)) if (/^logo\.(png|jpe?g|webp|svg)$/u.test(name)) await fs.rm(path.join(directory, name));
    logo = undefined;
    if (input.logo) {
      const match = /^data:image\/(png|jpeg|webp|svg\+xml);base64,(.+)$/u.exec(input.logo);
      if (!match) throw new Error("The logo must be a PNG, JPEG, WebP or SVG image.");
      const extension = match[1] === "jpeg" ? "jpg" : match[1] === "svg+xml" ? "svg" : match[1];
      logo = `logo.${extension}`;
      await fs.writeFile(path.join(directory, logo), Buffer.from(match[2], "base64"));
    }
  }
  const metadata = contentV3FolderMetadataSchema.parse({
    kind: input.kind, ...(logo ? { logo } : {}),
    ...(input.rules.trim() ? { rules: input.rules.trim() } : {}), ...(input.website.trim() ? { website: input.website.trim() } : {}),
  });
  return metadata.kind === "folder" && !metadata.logo && !metadata.rules && !metadata.website ? null : metadata;
}
