import { promises as fs } from "node:fs";
import path from "node:path";
import type { ArchivePaper, SourcePdfSite } from "../domain/source-pdf-sync.js";

const exists = (file: string) => fs.access(file).then(() => true, () => false);

interface IndexEntry { year: number; level?: string; site: string; file: string; title?: string }

/** Levels that are not a question paper of their own. */
const notPapers = new Set(["answers", "other"]);

export type ArchivePaperFile = Omit<ArchivePaper, "sha256"> & { contest: string; absolute: string };

/** Every sources/<contest>/index.json folder (ikmc, iksc, iklc, …). */
async function archiveContests(root: string) {
  const entries = await fs.readdir(path.join(root, "sources"), { withFileTypes: true }).catch(() => []);
  const contests: string[] = [];
  for (const entry of entries)
    if (entry.isDirectory() && await exists(path.join(root, "sources", entry.name, "index.json"))) contests.push(entry.name);
  return contests.sort();
}

/**
 * The PDF question papers of every contest archive under sources/ that can become V3 quizzes: papers with a
 * year, whatever their contest or level. Answer keys and other non-paper files are left out.
 */
export async function readArchive(root: string, allowMissing = false): Promise<ArchivePaperFile[]> {
  const contests = await archiveContests(root);
  if (!contests.length && !allowMissing) throw new Error("sources/ has no archive yet. Download papers from a source site first.");
  const papers: ArchivePaperFile[] = [];
  for (const contest of contests) {
    const raw = JSON.parse(await fs.readFile(path.join(root, "sources", contest, "index.json"), "utf8"));
    const entries: IndexEntry[] = Array.isArray(raw) ? raw : raw?.files ?? [];
    for (const entry of entries) {
      const level = typeof entry.level === "string" && entry.level ? entry.level : undefined;
      if ((level && notPapers.has(level)) || !Number.isInteger(Number(entry.year)) || typeof entry.file !== "string") continue;
      if (!entry.file.toLowerCase().endsWith(".pdf")) continue;
      // matematica.pt papers are the Euro edition; every other site carries the international paper.
      const site: SourcePdfSite = /matematica/.test(String(entry.site)) ? "matematica-pt" : "kangaroo-pakistan";
      for (const candidate of [entry.file, path.join("sources", contest, entry.file)]) {
        if (path.isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..")) continue;
        const absolute = path.join(root, candidate);
        if (await exists(absolute)) {
          papers.push({ contest, year: Number(entry.year), ...(level ? { level } : {}), ...(typeof entry.title === "string" && entry.title.trim() ? { title: entry.title.trim() } : {}), site, file: candidate.split(path.sep).join("/"), absolute });
          break;
        }
      }
    }
  }
  return papers.sort((a, b) => a.contest.localeCompare(b.contest) || (a.level ?? "").localeCompare(b.level ?? "") || a.year - b.year || a.site.localeCompare(b.site));
}
