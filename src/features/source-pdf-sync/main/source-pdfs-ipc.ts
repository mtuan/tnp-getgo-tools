import { promises as fs } from "node:fs";
import path from "node:path";
import { shell, type IpcMain } from "electron";
import {
  normalizeSourceRelativePath, type SourcePdfEntry, type SourcePdfFolderListing, type ArchiveImportPaper,
} from "../domain/source-pdf-browser.js";
import { readArchive } from "./archive-papers.js";

interface IndexEntry { year?: unknown; level?: unknown; site?: unknown; file?: unknown }

/** Resolves a sources/-relative path and checks, through symlinks too, that it stays inside sources/. */
async function resolveInSources(root: string, value: unknown): Promise<{ relative: string; absolute: string }> {
  const relative = normalizeSourceRelativePath(value);
  const sources = path.join(root, "sources");
  const absolute = path.join(sources, ...relative.split("/").filter(Boolean));
  const [realSources, realTarget] = await Promise.all([fs.realpath(sources), fs.realpath(absolute)]);
  if (realTarget !== realSources && !realTarget.startsWith(`${realSources}${path.sep}`))
    throw new Error(`${relative} is outside the sources folder.`);
  return { relative, absolute };
}

/** Level, site and year for archived papers, keyed by sources/-relative path, from every <folder>/index.json. */
async function paperMetadata(root: string, folder: string): Promise<Map<string, Pick<SourcePdfEntry, "year" | "level" | "site">>> {
  const metadata = new Map<string, Pick<SourcePdfEntry, "year" | "level" | "site">>();
  const top = folder.split("/")[0];
  if (!top) return metadata;
  const raw = JSON.parse(await fs.readFile(path.join(root, "sources", top, "index.json"), "utf8").catch(() => "[]"));
  const entries: IndexEntry[] = Array.isArray(raw) ? raw : Array.isArray(raw?.files) ? raw.files : [];
  for (const entry of entries) {
    if (typeof entry.file !== "string") continue;
    metadata.set(`${top}/${entry.file.replace(/\\/g, "/")}`, {
      year: Number.isInteger(Number(entry.year)) ? Number(entry.year) : undefined,
      level: typeof entry.level === "string" ? entry.level : undefined,
      site: typeof entry.site === "string" ? entry.site : undefined,
    });
  }
  return metadata;
}

async function countPdfs(directory: string): Promise<number> {
  let count = 0;
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    if (item.name.startsWith(".")) continue;
    if (item.isDirectory()) count += await countPdfs(path.join(directory, item.name));
    else if (item.isFile() && item.name.toLowerCase().endsWith(".pdf")) count += 1;
  }
  return count;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export async function listSourcePdfFolder(root: string, value: unknown): Promise<SourcePdfFolderListing> {
  const { relative, absolute } = await resolveInSources(root, value);
  const metadata = await paperMetadata(root, relative);
  const entries: SourcePdfEntry[] = [];
  for (const item of await fs.readdir(absolute, { withFileTypes: true })) {
    if (item.name.startsWith(".")) continue;
    const entryPath = relative ? `${relative}/${item.name}` : item.name;
    const full = path.join(absolute, item.name);
    if (item.isDirectory()) entries.push({ kind: "folder", name: item.name, path: entryPath, fileCount: await countPdfs(full) });
    else if (item.isFile() && item.name.toLowerCase().endsWith(".pdf"))
      entries.push({ kind: "file", name: item.name, path: entryPath, bytes: (await fs.stat(full)).size, ...metadata.get(entryPath) });
  }
  entries.sort((left, right) => left.kind.localeCompare(right.kind) === 0 ? byName.compare(left.name, right.name) : left.kind === "folder" ? -1 : 1);
  return { path: relative, entries };
}

async function listArchiveImportPapers(root: string): Promise<ArchiveImportPaper[]> {
  const papers = await readArchive(root, true);
  const entries = new Map<string, ArchiveImportPaper>();
  for (const paper of papers) {
    const file = paper.file.replace(/\\/g, "/");
    if (!file.startsWith("sources/") || !file.toLowerCase().endsWith(".pdf")) continue;
    const relative = file.slice("sources/".length);
    entries.set(relative, { path: relative, contest: paper.contest, ...(paper.level ? { level: paper.level } : {}) });
  }
  return [...entries.values()].sort((left, right) => byName.compare(left.path, right.path));
}

/** Lists folders and PDFs under the quiz repository's sources/ folder and opens a PDF in the system viewer. */
export function registerSourcePdfsIpc(ipcMain: IpcMain, repositoryRoot: () => Promise<string>) {
  ipcMain.handle("source-pdfs:list", async (_event, folder: unknown) => listSourcePdfFolder(await repositoryRoot(), folder ?? ""));
  ipcMain.handle("source-pdfs:import-papers", async () => listArchiveImportPapers(await repositoryRoot()));
  ipcMain.handle("source-pdfs:open", async (_event, file: unknown) => {
    const { absolute } = await resolveInSources(await repositoryRoot(), file);
    if (!absolute.toLowerCase().endsWith(".pdf") || !(await fs.stat(absolute)).isFile()) throw new Error("Only PDF files in sources can be opened.");
    const error = await shell.openPath(absolute);
    if (error) throw new Error(error);
  });
  // A stored PDF's bytes, for the Source sites preview.
  ipcMain.handle("source-pdfs:read", async (_event, file: unknown) => {
    const { absolute } = await resolveInSources(await repositoryRoot(), file);
    if (!absolute.toLowerCase().endsWith(".pdf") || !(await fs.stat(absolute)).isFile()) throw new Error("Only PDF files in sources can be read.");
    return new Uint8Array(await fs.readFile(absolute));
  });
}
