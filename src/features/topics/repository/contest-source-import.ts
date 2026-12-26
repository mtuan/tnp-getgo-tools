import { promises as fs } from "node:fs";
import path from "node:path";
import { normalizeSourceRelativePath } from "../../source-pdf-sync/domain/source-pdf-browser.js";
import { createPdfPageSubset } from "../../ai/main/pdf-page-subset.js";
import type { SourceArchiveIndexEntry } from "../../source-sites/domain/source-sites.js";
import { fileSha256 } from "../../source-sites/main/file-hash.js";
import { archiveFolders, readArchiveIndex, serialized, writeArchiveIndex } from "../../source-sites/main/source-sites-repository.js";
import { levelSlug, seamoXRound } from "../domain/contest-source-candidates.js";
import { contestRounds, normalizeRound } from "../domain/contest-rounds.js";

/**
 * Puts a source file into the contest's own archive (sources/itmc/2019/grade-2-1.pdf) with the slot's level, round
 * and year, so the archive import converts it into that slot's topic. A file stored by a general site (gmaths.edu.vn)
 * is copied; a file already in the contest's archive is used as it is. Returns the path to import, relative to sources/.
 */
export async function placeInContestArchive(root: string, contestFolder: string, sourcePath: unknown, slot: { level: unknown; year: unknown; round: unknown }, pagesValue?: unknown): Promise<string> {
  const pages = pageRange(pagesValue);
  const relative = normalizeSourceRelativePath(sourcePath);
  const year = Number(slot.year);
  if (!relative.toLowerCase().endsWith(".pdf")) throw new Error("Only a PDF paper can be converted.");
  if (!Number.isInteger(year) || year < 1950 || year > 2100 || typeof slot.level !== "string" || typeof slot.round !== "string") throw new Error("Invalid slot.");
  const folder = contestFolder.toLowerCase();
  // A contest only source sites have papers for so far (ASMO) gets its archive with its first paper.
  if (!(await archiveFolders(root)).includes(folder)) {
    if (!/^[a-z0-9-]+$/.test(folder)) throw new Error(`sources/${folder} has no archive index.`);
    await serialized(async () => { if (!(await archiveFolders(root)).includes(folder)) await writeArchiveIndex(root, folder, []); });
  }
  const named = normalizeRound(contestFolder, slot.round);
  // TIMO has no main round: a paper with none has a round not known yet, and nothing tells which folder it goes to.
  const rounds = contestRounds(contestFolder);
  if (!named && rounds.length && !rounds.some(item => item.key === "")) throw new Error(`The round of ${path.basename(relative)} is not known. Set it on its source site page, then convert it.`);
  // SEAMO's archive keeps its X papers as levels of their own ("x-paper-b"); another round is kept beside the level.
  const slug = levelSlug(slot.level, contestFolder);
  const seamoX = named === seamoXRound;
  const level = seamoX && !slug.startsWith("x-") ? `x-${slug}` : slug;
  const round = seamoX ? "" : named;
  if (!/^[a-z0-9-]+$/.test(level)) throw new Error("Invalid level.");
  const source = path.join(root, "sources", ...relative.split("/"));
  if (!(await fs.stat(source)).isFile()) throw new Error(`${relative} is not a file.`);
  if (relative.startsWith(`${folder}/`) && !pages) {
    await serialized(async () => {
      const index = await readArchiveIndex(root, folder);
      const entry = index.find(item => `${folder}/${item.file.replace(/^sources\//, "").replace(new RegExp(`^${folder}/`), "")}` === relative);
      if (entry && placeAs(entry, level, round)) await writeArchiveIndex(root, folder, index);
    });
    return relative;
  }
  // One exam of a compilation: its pages become a PDF of their own first.
  const staged = pages ? path.join(root, "sources", folder, `.exam-${process.pid}-${Date.now()}.pdf`) : null;
  if (staged && pages) await createPdfPageSubset(source, staged, Array.from({ length: pages[1] - pages[0] + 1 }, (_, index) => pages[0] + index));
  try { return await placeFile(root, folder, contestFolder, relative, staged ?? source, year, level, round, pages); }
  finally { if (staged) await fs.rm(staged, { force: true }); }
}

/** Gives an archived paper the slot's level and round, so its quiz goes there; whether that changed it. */
function placeAs(entry: SourceArchiveIndexEntry, level: string, round: string): boolean {
  if (entry.level === level && (entry.round ?? "") === round) return false;
  entry.level = level;
  if (round) entry.round = round; else delete entry.round;
  return true;
}

function pageRange(value: unknown): [number, number] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length !== 2 || !value.every(page => Number.isInteger(page) && page >= 1) || value[0] > value[1])
    throw new Error("Invalid page range.");
  return [value[0], value[1]];
}

async function placeFile(root: string, folder: string, contestFolder: string, relative: string, source: string, year: number, level: string, round: string, pages?: [number, number]): Promise<string> {
  const sha256 = await fileSha256(source);
  return serialized(async () => {
    const index = await readArchiveIndex(root, folder);
    const origin = await originOf(root, relative);
    const label = `${origin.label ?? path.basename(relative)} (${relative}${pages ? `, pages ${pages[0]}–${pages[1]}` : ""})`;
    // Pages cut from a PDF are never the same bytes twice, so an earlier cut is known by its file and pages.
    const same = index.find(entry => entry.sha256 === sha256 || (pages && entry.label === label && entry.year === year));
    if (same) {
      if (placeAs(same, level, round)) await writeArchiveIndex(root, folder, index);
      return `${folder}/${same.file}`;
    }
    let file = "";
    for (let copy = 1; !file || index.some(entry => entry.file === file); copy += 1) file = `${year}/${level}-${copy}.pdf`;
    const target = path.join(root, "sources", folder, ...file.split("/"));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    index.push({
      year, level, ...(round ? { round } : {}), site: origin.site, url: origin.url, file, bytes: (await fs.stat(target)).size, sha256,
      label, contest: contestFolder.toUpperCase(), downloadedAt: new Date().toISOString(),
    });
    await writeArchiveIndex(root, folder, index);
    return `${folder}/${file}`;
  });
}

/** The site, link and label the source file was stored with, from its own archive's index. */
async function originOf(root: string, relative: string): Promise<{ site: string; url: string; label?: string }> {
  const [folder, ...rest] = relative.split("/");
  const entry = (await readArchiveIndex(root, folder)).find(item => item.file.replace(/^sources\//, "").replace(new RegExp(`^${folder}/`), "") === rest.join("/"));
  return { site: entry?.site ?? folder, url: entry?.url ?? "", ...(entry?.label ? { label: entry.label } : {}) };
}
