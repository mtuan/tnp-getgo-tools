import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { pdfArtworkDisplaySize, scannedPageWidths, type PdfArtworkPage } from "../domain/pdf-display-geometry.js";
import { readSourceAssetRegistry } from "./source-asset-registry.js";

export interface ImageDisplaySize { width: number; height: number }

interface ExtractElement { role?: unknown; asset?: unknown; sha256?: unknown; bbox?: unknown; displayWidth?: unknown; displayHeight?: unknown }
interface ExtractDocument {
  extractor?: { renderDpi?: number; displayDpi?: number };
  pages?: Array<Omit<PdfArtworkPage, "elements"> & { elements?: ExtractElement[] }>;
}

function validSize(width: unknown, height: unknown): ImageDisplaySize | null {
  return typeof width === "number" && typeof height === "number" && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height } : null;
}

/**
 * The size the import gives a quiz image, read only from the quiz's PDF extraction. It never looks at the sizes
 * written in the questions, because those are what a reset replaces. Null when the image is not from the PDF.
 */
export async function sourceImageDisplaySize(
  root: string,
  manifestPath: unknown,
  reference: unknown,
  pixelSize: (bytes: Buffer) => ImageDisplaySize,
): Promise<ImageDisplaySize | null> {
  if (typeof manifestPath !== "string" || !path.isAbsolute(manifestPath)) throw new Error("Invalid quiz.");
  const relative = path.relative(root, manifestPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Invalid quiz.");
  if (typeof reference !== "string" || !reference.startsWith("asset:")) throw new Error("Invalid asset.");
  const directory = path.dirname(manifestPath);
  const assets = path.join(directory, "assets");
  const file = path.resolve(assets, imageAssetPath(reference));
  const inside = path.relative(assets, file);
  if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) throw new Error("Invalid asset.");

  const name = path.basename(file);
  const bytes = await fs.readFile(file).catch(() => null);
  const sha256 = bytes && createHash("sha256").update(bytes).digest("hex");
  const matches = (item: { asset?: unknown; sha256?: unknown }) =>
    (typeof item.asset === "string" && path.basename(item.asset) === name) || Boolean(sha256 && item.sha256 === sha256);
  const extract = path.join(directory, "source-extract");

  for (const item of (await readSourceAssetRegistry(extract)).filter(matches).reverse()) {
    const size = validSize(item.displayWidth, item.displayHeight);
    if (size) return size;
  }

  const document = await fs.readFile(path.join(extract, "document.json"), "utf8")
    .then(text => JSON.parse(text) as ExtractDocument).catch(() => null);
  const pages = document?.pages ?? [];
  const scanWidths = scannedPageWidths(pages);
  for (const page of pages) {
    const element = page.elements?.find(matches);
    if (!element) continue;
    const scanWidth = scanWidths.get(page.number);
    const size = (scanWidth ? pdfArtworkDisplaySize(element.bbox, scanWidth) : undefined)
      ?? validSize(element.displayWidth, element.displayHeight)
      ?? pdfArtworkDisplaySize(element.bbox);
    if (size) return size;
  }

  // Native PDF images are named page-NNN-image-NNN; other page-NNN-* assets are crops of the page render.
  if (!bytes || !document?.extractor || !/^page-\d+-/.test(name) || /^page-\d+-image-\d+\./.test(name)) return null;
  const pixels = pixelSize(bytes);
  const scale = (document.extractor.displayDpi ?? 96) / (document.extractor.renderDpi ?? 600);
  return validSize(pixels.width * scale, pixels.height * scale);
}
