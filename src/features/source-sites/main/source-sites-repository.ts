import { promises as fs } from "node:fs";
import path from "node:path";
import {
  parseSourceSiteInput, seededSourceSites, slugify, type SourceArchiveIndexEntry, type SourceSite, type SourceSiteScanResult, type SourceSiteScanSummary,
} from "../domain/source-sites.js";

const sitesPath = (root: string) => path.join(root, "sources", "sites.json");
const indexPath = (root: string, folder: string) => path.join(root, "sources", folder, "index.json");

let writeChain: Promise<unknown> = Promise.resolve();
/** Serializes every read-modify-write of sites.json and index.json files. */
export function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeChain.then(operation, operation);
  writeChain = result.catch(() => undefined);
  return result;
}

async function writeJson(file: string, value: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(temporary, file);
}

/** The site list in sources/sites.json; the seeded sites when the file does not exist yet. */
export async function readSourceSites(root: string): Promise<SourceSite[]> {
  const text = await fs.readFile(sitesPath(root), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (text === null) return structuredClone(seededSourceSites);
  const value = JSON.parse(text) as { sites?: SourceSite[] };
  return Array.isArray(value.sites) ? value.sites : [];
}

const writeSourceSites = (root: string, sites: SourceSite[]) => writeJson(sitesPath(root), { sites });

export function createSourceSite(root: string, value: unknown): Promise<SourceSite> {
  return serialized(async () => {
    const input = parseSourceSiteInput(value);
    const sites = await readSourceSites(root);
    const base = slugify(input.name) || slugify(new URL(input.url).host) || "site";
    let id = base;
    for (let suffix = 2; sites.some(site => site.id === id); suffix += 1) id = `${base}-${suffix}`;
    const site: SourceSite = { id, ...input, indexSite: id };
    await writeSourceSites(root, [...sites, site]);
    return site;
  });
}

export function updateSourceSite(root: string, id: unknown, value: unknown): Promise<SourceSite> {
  return serialized(async () => {
    const sites = await readSourceSites(root);
    const index = sites.findIndex(site => site.id === id);
    if (index < 0) throw new Error("This site no longer exists.");
    const site: SourceSite = { ...sites[index], ...parseSourceSiteInput(value) };
    if (!site.followPattern) delete site.followPattern;
    if (!site.notes) delete site.notes;
    sites[index] = site;
    await writeSourceSites(root, sites);
    return site;
  });
}

/** Removes a site from the list; its downloaded files and index entries stay. */
export function deleteSourceSite(root: string, id: unknown): Promise<string> {
  return serialized(async () => {
    const sites = await readSourceSites(root);
    if (!sites.some(site => site.id === id)) throw new Error("This site no longer exists.");
    await writeSourceSites(root, sites.filter(site => site.id !== id));
    return String(id);
  });
}

export function recordSourceSiteScan(root: string, id: string, summary: SourceSiteScanSummary): Promise<void> {
  return serialized(async () => {
    const sites = await readSourceSites(root);
    const site = sites.find(item => item.id === id);
    if (!site) return;
    site.lastScan = summary;
    await writeSourceSites(root, sites);
  });
}

const scanResultPath = (root: string, id: string) => path.join(root, "sources", "site-scans", `${id}.json`);

/** The files a site's last scan listed; none before its first scan. */
export async function readScanResult(root: string, id: string): Promise<SourceSiteScanResult | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const text = await fs.readFile(scanResultPath(root, id), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : JSON.parse(text) as SourceSiteScanResult;
}

export const writeScanResult = (root: string, result: SourceSiteScanResult) => writeJson(scanResultPath(root, result.siteId), result);

/** Every archive folder under sources/ that has an index.json. */
export async function archiveFolders(root: string): Promise<string[]> {
  const entries = await fs.readdir(path.join(root, "sources"), { withFileTypes: true }).catch(() => []);
  const folders: string[] = [];
  for (const entry of entries)
    if (entry.isDirectory() && await fs.access(indexPath(root, entry.name)).then(() => true, () => false)) folders.push(entry.name);
  return folders.sort();
}

export async function readArchiveIndex(root: string, folder: string): Promise<SourceArchiveIndexEntry[]> {
  try {
    const value = JSON.parse(await fs.readFile(indexPath(root, folder), "utf8"));
    return Array.isArray(value) ? value : Array.isArray(value?.files) ? value.files : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function writeArchiveIndex(root: string, folder: string, entries: SourceArchiveIndexEntry[]) {
  const sorted = [...entries].sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.file.localeCompare(b.file));
  await writeJson(indexPath(root, folder), sorted);
}

/** An index entry's file, relative to the repository, or null when it is not on disk. */
export async function indexedFile(root: string, folder: string, entry: Pick<SourceArchiveIndexEntry, "file">): Promise<string | null> {
  for (const candidate of [entry.file, path.posix.join("sources", folder, entry.file)]) {
    if (path.isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..")) continue;
    if (await fs.access(path.join(root, candidate)).then(() => true, () => false)) return candidate.replace(/\\/g, "/");
  }
  return null;
}

/** Whether an index entry belongs to a site. */
export const entryOfSite = (site: Pick<SourceSite, "indexSite">, entry: Pick<SourceArchiveIndexEntry, "site" | "alsoFrom">) =>
  entry.site === site.indexSite || Boolean(entry.alsoFrom?.includes(site.indexSite));
