import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { cachedSourceExtraction, hasUnreadablePages } from "../../topics/main/source-pdf-extract-cache.js";

export type PdfImportStage = "extract" | "assemble" | "assemble-verified-artwork" | "assemble-complete-artwork" | "verify-bilingual" | "enrich-bilingual";

export function pdfImportCheckpoint(root: string, jobId: string) {
  if (!/^[a-z0-9-]+$/i.test(jobId)) throw new Error("Invalid PDF import job ID.");
  const staging = path.join(path.dirname(root), ".getgo-pdf-import-checkpoints", jobId);
  const marker = (stage: PdfImportStage) => path.join(staging, ".checkpoints", `${stage}.json`);
  return {
    staging,
    async completed(stage: PdfImportStage) {
      return fs.access(marker(stage)).then(() => true, () => false);
    },
    async mark(stage: PdfImportStage) {
      await fs.mkdir(path.dirname(marker(stage)), { recursive: true });
      await fs.writeFile(marker(stage), `${JSON.stringify({ stage, completedAt: new Date().toISOString() })}\n`, { flag: "wx" });
    },
    invalidate: (stage: PdfImportStage) => fs.rm(marker(stage), { force: true }),
    async reset() {
      await fs.rm(staging, { recursive: true, force: true });
      await fs.mkdir(staging, { recursive: true });
    },
    discard: () => fs.rm(staging, { recursive: true, force: true }),
  };
}

export async function checkpointSourceMatches(sourcePdf: string, stagedPdf: string) {
  const [source, staged] = await Promise.all([
    fs.readFile(sourcePdf).catch(() => null),
    fs.readFile(stagedPdf).catch(() => null),
  ]);
  return Boolean(source && staged && source.equals(staged));
}

/**
 * Copies a finished extraction of this PDF into `target`: the one beside it (source-extract/), or with `root`, the
 * one the "Read source PDFs" job saved for the same bytes. Returns false when there is none.
 */
export async function copyVerifiedSourceExtraction(sourcePdf: string, target: string, root?: string) {
  const source = path.join(path.dirname(sourcePdf), "source-extract");
  const documentFile = path.join(source, "document.json");
  const document = await fs.readFile(documentFile, "utf8").then(JSON.parse).catch(() => null);
  const bytes = await fs.readFile(sourcePdf);
  if (document?.source?.sha256 && document.source.sha256 === createHash("sha256").update(bytes).digest("hex") && !hasUnreadablePages(document)) {
    await fs.cp(source, target, { recursive: true, errorOnExist: true, force: false });
    return true;
  }
  const cached = root ? await cachedSourceExtraction(root, sourcePdf) : null;
  if (!cached) return false;
  await fs.cp(cached, target, { recursive: true, errorOnExist: true, force: false });
  return true;
}
