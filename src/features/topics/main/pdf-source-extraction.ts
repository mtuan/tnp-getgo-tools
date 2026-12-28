import { pdfArtworkDisplaySize, scannedPageWidths } from "../domain/pdf-display-geometry.js";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { nativeImage } from "electron";
import { readSourceAssetRegistry, registerSourceAsset } from "./source-asset-registry.js";
import type { QuizSourceExtractImage, QuizSourceExtraction } from "../../../shared/domain/pdf-source-extraction.js";
import { imageAssetPath, formatImageAssetReference } from "../../../shared/domain/image-asset-reference.js";
import { contentTopicsRoot } from "../repository/content-source.js";
import { resolveContentV2QuizSourcePdf } from "../repository/content-v2-repository.js";

const execFileAsync = promisify(execFile);
const extractionTasks = new Map<string, Promise<QuizSourceExtraction>>();
const imageMimeTypes: Record<string, string> = {
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

type ExtractDocument = {
  schemaVersion: number;
  source?: { filename?: string; sha256?: string };
  summary?: { pages?: number; text?: number; image?: number; drawing?: number };
  pages?: Array<{ number: number; width?: number; elements?: Array<Record<string, unknown>> }>;
};

const validId = (value: string, label: string) => {
  if (!/^[a-z][a-z0-9_-]*$/.test(value)) throw new Error(`Invalid ${label}.`);
  return value;
};

export async function resolveQuizSourcePdfPath(root: string, manifestPathValue: unknown): Promise<string> {
  if (typeof manifestPathValue !== "string" || !path.isAbsolute(manifestPathValue) || !["manifest.json", "quiz.json"].includes(path.basename(manifestPathValue)))
    throw new Error("Invalid quiz path.");
  const repositoryRelative = path.relative(root, manifestPathValue);
  if (repositoryRelative.startsWith("..") || path.isAbsolute(repositoryRelative))
    throw new Error("Quiz is outside the selected repository.");
  if (path.basename(manifestPathValue) === "manifest.json") {
    const sourcePdf = path.join(path.dirname(manifestPathValue), "source.pdf");
    await fs.access(sourcePdf).catch(() => { throw new Error("This quiz does not have a source PDF."); });
    return sourcePdf;
  }
  const v3 = repositoryRelative.split(path.sep);
  if (v3[0] === "content-v3") {
    const document = JSON.parse(await fs.readFile(manifestPathValue, "utf8"));
    const fields = path.basename(manifestPathValue) === "manifest.json" ? document.fields : document;
    if (path.basename(manifestPathValue) === "manifest.json" && document.type !== "quiz")
      throw new Error("The selected V3 folder is not a quiz.");
    validId(String(fields?.id ?? ""), "quiz ID");
    const pdf = path.join(path.dirname(manifestPathValue), "source.pdf");
    await fs.access(pdf);
    return pdf;
  }
  const relative = path.relative(contentTopicsRoot(root), manifestPathValue);
  const parts = relative.split(path.sep);
  if (relative.startsWith("..") || path.isAbsolute(relative) || parts.length !== 4 || parts[1] !== "quizzes" || parts[3] !== "quiz.json")
    throw new Error("Quiz is outside the selected repository.");
  const sourcePdf = await resolveContentV2QuizSourcePdf(root, validId(parts[0], "topic ID"), validId(parts[2], "quiz ID"));
  if (!sourcePdf) throw new Error("This quiz does not have a source PDF.");
  return sourcePdf;
}

function safeChild(root: string, relativePath: string, label: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes(".."))
    throw new Error(`Invalid ${label}.`);
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error(`Invalid ${label}.`);
  return resolved;
}

async function fileSha256(filePath: string): Promise<string> {
  return createHash("sha256").update(await fs.readFile(filePath)).digest("hex");
}

async function loadExtraction(sourcePdf: string, extractDirectory: string): Promise<QuizSourceExtraction> {
  const documentPath = path.join(extractDirectory, "document.json");
  const document = JSON.parse(await fs.readFile(documentPath, "utf8")) as ExtractDocument;
  if (document.schemaVersion !== 1 || !Array.isArray(document.pages))
    throw new Error("The saved PDF extraction is invalid.");
  const images: QuizSourceExtractImage[] = [];
  const scanWidths = scannedPageWidths(document.pages);
  for (const page of document.pages) {
    for (const element of page.elements ?? []) {
      if (element.type !== "image" || element.role === "scanned-page" || element.role === "bitmap-fragment" || typeof element.id !== "string" || typeof element.asset !== "string" || typeof element.page !== "number") continue;
      const assetPath = safeChild(extractDirectory, element.asset, "extracted image path");
      await fs.access(assetPath);
      const scanWidth = scanWidths.get(page.number);
      const scanSize = scanWidth ? pdfArtworkDisplaySize(element.bbox, scanWidth) : undefined;
      images.push({
        id: element.id,
        page: element.page,
        asset: element.asset,
        ...(typeof element.width === "number" ? { width: element.width } : {}),
        ...(typeof element.height === "number" ? { height: element.height } : {}),
        ...(typeof element.displayWidth === "number" ? { displayWidth: element.displayWidth } : {}),
        ...(typeof element.displayHeight === "number" ? { displayHeight: element.displayHeight } : {}),
        ...(scanSize ? { displayWidth: scanSize.width, displayHeight: scanSize.height } : {}),
        ...(typeof element.sha256 === "string" ? { sha256: element.sha256 } : {}),
      });
    }
  }
  images.push(...await readSourceAssetRegistry(extractDirectory));
  return {
    sourceSha256: document.source?.sha256 ?? await fileSha256(sourcePdf),
    summary: {
      pages: document.summary?.pages ?? document.pages.length,
      text: document.summary?.text ?? 0,
      images: images.length,
    },
    images,
  };
}

export async function findPython(): Promise<string> {
  const candidates = process.platform === "win32"
    ? ["python", "py", "python3"]
    : ["python3", "/opt/homebrew/Caskroom/miniconda/base/bin/python3", "python"];
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-c", "import fitz; import PIL"], { timeout: 10_000 });
      return candidate;
    } catch { /* Try the next configured Python binary. */ }
  }
  throw new Error("PDF extraction requires Python with PyMuPDF installed.");
}

export async function renderSourceFigures(root: string, pdf: string, extraction: string, groupsFile: string, scanRegions = false): Promise<
  Array<{ anchor: string; element?: { id: string; type: "image"; page: number; asset: string; sha256: string; derivedFrom: string[]; bbox?: number[] }; error?: string }>
> {
  const script = path.join(root, "tools", "pdf-source-extractor", "render_figures.py");
  const { stdout } = await execFileAsync(await findPython(), [script, pdf, extraction, groupsFile, ...(scanRegions ? ["--scan-regions"] : [])], {
    maxBuffer: 4 * 1024 * 1024,
    timeout: 60_000,
  }).catch((error: { code?: number; stdout?: string }) => {
    // Exit code 1 means some regions failed; their errors are in the JSON result.
    if (error.code === 1 && error.stdout?.trim().startsWith("[")) return { stdout: error.stdout };
    throw error;
  });
  return JSON.parse(stdout);
}

/** What an extraction did about a page watermark, for the job log. Empty when the PDF has none. */
export async function extractionWatermarkNotes(extraction: string): Promise<string[]> {
  const { watermark } = JSON.parse(await fs.readFile(path.join(extraction, "document.json"), "utf8")) as { watermark?: { removed?: boolean; remaining?: boolean } };
  return [
    ...(watermark?.removed ? ["The page watermark was left out of the cropped images."] : []),
    ...(watermark?.remaining ? ["This PDF has a watermark or background that cannot be separated from its pages, so cropped images may still show it. Check the images."] : []),
  ];
}

/** Renders whole PDF pages to PNG files (for the AI to locate artwork), returning page number → file. */
export async function renderPdfPages(pdf: string, pages: number[], directory: string, dpi = 110): Promise<Map<number, string>> {
  await fs.mkdir(directory, { recursive: true });
  const script = "import sys, fitz\nd = fitz.open(sys.argv[1])\nfor n in sys.argv[4:]:\n    d[int(n) - 1].get_pixmap(dpi=int(sys.argv[3])).save(f'{sys.argv[2]}/page-{int(n):03d}.png')";
  await execFileAsync(await findPython(), ["-I", "-c", script, pdf, directory, String(dpi), ...pages.map(String)], { timeout: 60_000 });
  return new Map(pages.map(page => [page, path.join(directory, `page-${String(page).padStart(3, "0")}.png`)]));
}

export async function createExtraction(root: string, sourcePdf: string, extractDirectory: string): Promise<void> {
  const scriptPath = path.join(root, "tools", "pdf-source-extractor", "extract.py");
  await fs.access(scriptPath).catch(() => { throw new Error("The PDF source extractor is not available in this quiz repository."); });
  const timeout = 5 * 60_000;
  const temporaryDirectory = path.join(path.dirname(sourcePdf), `.source-extract-${process.pid}-${Date.now()}`);
  try {
    const python = await findPython();
    try {
      await execFileAsync(python, [scriptPath, sourcePdf, temporaryDirectory], {
        maxBuffer: 20 * 1024 * 1024,
        timeout,
      });
    } catch (cause) {
      const failure = cause as NodeJS.ErrnoException & {
        killed?: boolean; signal?: NodeJS.Signals; stderr?: string; stdout?: string;
      };
      const reason = failure.killed
        ? `PDF extraction timed out after ${timeout / 60_000} minutes.`
        : `PDF extraction failed${failure.code === undefined ? "" : ` (exit ${failure.code})`}.`;
      const diagnostics = [
        failure.signal && `Signal: ${failure.signal}`,
        `Source: ${sourcePdf}`,
        failure.stderr?.trim() && `Extractor stderr:\n${failure.stderr.trim().slice(-16_000)}`,
        failure.stdout?.trim() && `Extractor stdout:\n${failure.stdout.trim().slice(-4_000)}`,
      ].filter(Boolean);
      throw new Error([reason, ...diagnostics, failure.message].filter(Boolean).join("\n"), { cause });
    }
    await fs.rename(temporaryDirectory, extractDirectory);
  } finally {
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export function ensureQuizSourceExtraction(root: string, manifestPath: unknown): Promise<QuizSourceExtraction> {
  const key = String(manifestPath);
  const existing = extractionTasks.get(key);
  if (existing) return existing;
  const task = (async () => {
    const sourcePdf = await resolveQuizSourcePdfPath(root, manifestPath);
    const extractDirectory = path.join(path.dirname(sourcePdf), "source-extract");
    try {
      await fs.access(path.join(extractDirectory, "document.json"));
    } catch {
      await createExtraction(root, sourcePdf, extractDirectory);
    }
    return loadExtraction(sourcePdf, extractDirectory);
  })().finally(() => extractionTasks.delete(key));
  extractionTasks.set(key, task);
  return task;
}

export async function readQuizSourceExtractImage(root: string, manifestPath: unknown, assetValue: unknown): Promise<string> {
  if (typeof assetValue !== "string") throw new Error("Invalid extracted image.");
  const sourcePdf = await resolveQuizSourcePdfPath(root, manifestPath);
  const extractDirectory = path.join(path.dirname(sourcePdf), "source-extract");
  const assetPath = safeChild(extractDirectory, assetValue, "extracted image path");
  const mimeType = imageMimeTypes[path.extname(assetPath).toLowerCase()];
  if (!mimeType) throw new Error("This extracted image format cannot be previewed.");
  return `data:${mimeType};base64,${(await fs.readFile(assetPath)).toString("base64")}`;
}

export async function replaceQuizAssetFromSourceExtract(root: string, manifestPath: unknown, targetReference: unknown, sourceAssetValue: unknown, sourceManifestPath?: unknown): Promise<{ preview: string }> {
  if (typeof manifestPath !== "string" || typeof targetReference !== "string" || !targetReference.startsWith("asset:") || typeof sourceAssetValue !== "string")
    throw new Error("Invalid image selection.");
  const targetRelative = path.relative(root, manifestPath);
  if (!path.isAbsolute(manifestPath) || targetRelative.startsWith("..") || path.isAbsolute(targetRelative)) throw new Error("Invalid destination quiz.");
  const sourceOwner = sourceManifestPath ?? manifestPath;
  if (typeof sourceOwner !== "string" || path.relative(root, sourceOwner).startsWith("..")) throw new Error("Invalid source quiz.");
  const sourcePdf = sourceAssetValue.startsWith("asset:") ? null : await resolveQuizSourcePdfPath(root, sourceOwner);
  const extractDirectory = path.join(path.dirname(sourcePdf ?? sourceOwner), sourcePdf ? "source-extract" : "assets");
  const sourceAsset = safeChild(extractDirectory, sourceAssetValue.startsWith("asset:") ? imageAssetPath(sourceAssetValue) : sourceAssetValue, "extracted image path");
  const assetsDirectory = path.join(path.dirname(manifestPath), "assets");
  const targetAsset = safeChild(assetsDirectory, imageAssetPath(targetReference), "quiz asset path");
  await fs.mkdir(assetsDirectory, { recursive: true });
  const sourceBytes = await fs.readFile(sourceAsset);
  const sourceExtension = path.extname(sourceAsset).toLowerCase();
  const targetExtension = path.extname(targetAsset).toLowerCase();
  const image = nativeImage.createFromBuffer(sourceBytes);
  if (image.isEmpty()) throw new Error("The selected extracted image is invalid.");
  let targetBytes: Buffer;
  if (targetExtension === ".png") targetBytes = image.toPNG();
  else if (targetExtension === ".jpg" || targetExtension === ".jpeg") targetBytes = image.toJPEG(95);
  else if (sourceExtension === targetExtension) targetBytes = sourceBytes;
  else throw new Error("Choose an extracted image with the same file type as the current question image.");
  await fs.writeFile(targetAsset, targetBytes);
  const mimeType = imageMimeTypes[targetExtension];
  if (!mimeType) throw new Error("The current question image format cannot be updated.");
  return { preview: `data:${mimeType};base64,${targetBytes.toString("base64")}` };
}

export async function addQuizAssetFromSourceExtract(
  root: string,
  manifestPath: unknown,
  sourceAssetValue: unknown,
  sourceManifestPath?: unknown,
): Promise<{ reference: string; preview: string }> {
  if (typeof manifestPath !== "string" || typeof sourceAssetValue !== "string")
    throw new Error("Invalid image selection.");
  const targetRelative = path.relative(root, manifestPath);
  if (!path.isAbsolute(manifestPath) || targetRelative.startsWith("..") || path.isAbsolute(targetRelative)) throw new Error("Invalid destination quiz.");
  const sourcePdf = await resolveQuizSourcePdfPath(root, sourceManifestPath ?? manifestPath);
  const extractDirectory = path.join(path.dirname(sourcePdf), "source-extract");
  const sourceAsset = safeChild(extractDirectory, sourceAssetValue, "extracted image path");
  const extension = path.extname(sourceAsset).toLowerCase();
  const mimeType = imageMimeTypes[extension];
  if (!mimeType) throw new Error("This extracted image format cannot be added.");
  const bytes = await fs.readFile(sourceAsset);
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty())
    throw new Error("The selected extracted image is invalid.");
  const size = image.getSize();
  const extraction = await loadExtraction(sourcePdf, extractDirectory);
  const source = extraction.images.find(item => item.asset === sourceAssetValue);
  const document = JSON.parse(await fs.readFile(path.join(extractDirectory, "document.json"), "utf8")) as ExtractDocument;
  const element = document.pages?.flatMap(page => page.elements ?? []).find(item => item.asset === sourceAssetValue);
  const bounds = element?.bbox as number[] | undefined;
  const displayWidth = source?.displayWidth ?? (bounds ? Math.round((bounds[2] - bounds[0]) * 4 / 3) : size.width);
  const displayHeight = source?.displayHeight ?? (bounds ? Math.round((bounds[3] - bounds[1]) * 4 / 3) : size.height);
  const registered = await registerSourceAsset(extractDirectory, image.toPNG(), {
    ...size, displayWidth, displayHeight, page: source?.page ?? 1, sourceElementIds: source ? [source.id] : [],
  }, "selected");
  const filename = path.basename(registered.asset);
  const assetsDirectory = path.join(path.dirname(manifestPath), "assets");
  await fs.mkdir(assetsDirectory, { recursive: true });
  await fs.writeFile(path.join(assetsDirectory, filename), image.toPNG());
  return {
    reference: formatImageAssetReference({ path: filename, width: displayWidth, height: displayHeight, customSize: true }),
    preview: `data:${mimeType};base64,${bytes.toString("base64")}`,
  };
}
