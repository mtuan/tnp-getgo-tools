import { promises as fs } from "node:fs";
import path from "node:path";
import { kangarooLevels, type ArchivePaper, type KangarooLevel, type SourcePdfSite } from "../domain/source-pdf-sync.js";

const exists = (file: string) => fs.access(file).then(() => true, () => false);

interface IndexEntry { year: number; level: string; site: string; file: string }

export async function readArchive(root: string, allowMissing = false): Promise<Array<Omit<ArchivePaper, "sha256"> & { absolute: string }>> {
  const indexPath = path.join(root, "sources", "ikmc", "index.json");
  const raw = JSON.parse(await fs.readFile(indexPath, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (allowMissing && error.code === "ENOENT") return "[]";
    throw new Error("sources/ikmc/index.json was not found. Run Sync missing source PDFs first.");
  }));
  const entries: IndexEntry[] = Array.isArray(raw) ? raw : raw?.files ?? [];
  const papers: Array<Omit<ArchivePaper, "sha256"> & { absolute: string }> = [];
  for (const entry of entries) {
    if (!(kangarooLevels as readonly string[]).includes(entry.level) || !Number.isInteger(Number(entry.year))) continue;
    const site: SourcePdfSite | null = /matematica/.test(entry.site) ? "matematica-pt" : /pakistan/.test(entry.site) ? "kangaroo-pakistan" : null;
    if (!site || typeof entry.file !== "string") continue;
    for (const candidate of [entry.file, path.join("sources", "ikmc", entry.file)]) {
      if (path.isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..")) continue;
      const absolute = path.join(root, candidate);
      if (await exists(absolute)) {
        papers.push({ year: Number(entry.year), level: entry.level as KangarooLevel, site, file: candidate.split(path.sep).join("/"), absolute });
        break;
      }
    }
  }
  return papers.sort((a, b) => a.level.localeCompare(b.level) || a.year - b.year || a.site.localeCompare(b.site));
}
