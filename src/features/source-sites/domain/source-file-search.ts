import { fillSourceFileFacts } from "./source-file-facts.js";
import type { FoundSourceFile, SourceArchiveIndexEntry, SourceSite } from "./source-sites.js";

/**
 * Search across every source site's files, for the Source sites page: each file the sites' last scans listed and
 * each file stored in an archive index, one row per URL.
 */

/** downloaded: stored under sources/ (`path`). found: listed by a scan, not stored. failed: its latest download failed. dead: its link no longer works. */
export type SourceFileSearchStatus = "downloaded" | "found" | "failed" | "dead";

export interface SourceFileSearchSite { id: string; name: string }

export interface SourceFileSearchItem {
  /** The URL, or for a stored file without one (a local folder's PDF) its path. */
  key: string;
  url: string;
  label?: string;
  /** The stored file's name, else the last part of the URL. */
  name: string;
  /** Relative to sources/; "" when not downloaded. */
  path: string;
  /** The sites that list or stored the file; the first is the one to download it from. */
  sites: SourceFileSearchSite[];
  year?: number;
  level?: string;
  contest?: string;
  extension: string;
  status: SourceFileSearchStatus;
  /** Why the latest download failed. */
  error?: string;
}

/** Lower case, without Vietnamese and other accents ("Đề thi" → "de thi"), so a search ignores both. */
export function foldSearchText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}

/** The words of a search; empty when there is nothing to search for. */
export const searchWords = (query: string) => foldSearchText(query).split(/\s+/).filter(Boolean);

function decoded(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** The text a file is matched against: its name, label, URL (also decoded), saved path and site names. */
export function searchTextOf(item: SourceFileSearchItem): string {
  return foldSearchText([item.name, item.label ?? "", item.url, decoded(item.url), item.path, item.contest ?? "", ...item.sites.map(site => site.name)].join(" \n "));
}

/** The files that hold every word of the query, case and accents ignored; none for an empty query. */
export function searchSourceFiles(items: Array<SourceFileSearchItem & { searchText?: string }>, query: string): SourceFileSearchItem[] {
  const words = searchWords(query);
  if (!words.length) return [];
  return items.filter(item => {
    const text = item.searchText ?? searchTextOf(item);
    return words.every(word => text.includes(word));
  });
}

/** The last part of a URL's path, decoded: "De_thi_2023.pdf". */
function urlName(url: string) {
  try { return decoded(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "") || url; } catch { return url; }
}

const extensionOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";

export interface SourceFileSearchInput {
  sites: Array<Pick<SourceSite, "id" | "name" | "indexSite" | "kind" | "folder">>;
  /** Per site id, the files its last scan listed. */
  scans: Map<string, FoundSourceFile[]>;
  /** The stored files: each archive index entry with its folder and its path relative to sources/ (null when it is not on disk). */
  stored: Array<{ folder: string; entry: SourceArchiveIndexEntry; path: string | null }>;
  /** Per URL, why its latest download failed (absent when it did not fail). */
  failures?: Map<string, string>;
  /** Per URL, the answer of a site that no longer has the file. */
  dead?: Record<string, { error: string }>;
}

/**
 * Every file of every site, one per URL: a stored file (with its aliases) and the scans that list it become one row
 * with its saved path; scanned files not stored are "found", or "failed" when their latest download failed.
 */
export function buildSourceFileSearchIndex({ sites, scans, stored, failures = new Map(), dead = {} }: SourceFileSearchInput): SourceFileSearchItem[] {
  const byIndexSite = new Map(sites.map(site => [site.indexSite, { id: site.id, name: site.name }]));
  const byId = new Map(sites.map(site => [site.id, { id: site.id, name: site.name }]));
  // A local folder source owns every file in its folder, whoever added it (as on its own page).
  const byFolder = new Map(sites.filter(site => site.kind === "folder").map(site => [site.folder, { id: site.id, name: site.name }]));
  const items = new Map<string, SourceFileSearchItem>();
  const byUrl = new Map<string, SourceFileSearchItem>();
  const addSite = (item: SourceFileSearchItem, site: SourceFileSearchSite | undefined) => {
    if (site && !item.sites.some(known => known.id === site.id)) item.sites.push(site);
  };

  for (const { folder, entry, path } of stored) {
    if (path === null) continue;
    const relative = path.replace(/^sources\//, "");
    const key = entry.url || `sources/${relative}`;
    const existing = (entry.url && byUrl.get(entry.url)) || items.get(key);
    // The same file stored twice (in two folders): the first stays, the other's sites join it.
    const item = existing ?? {
      key, url: entry.url, label: entry.label || entry.title, name: relative.split("/").pop() ?? relative, path: relative, sites: [],
      year: entry.year, level: entry.level, contest: entry.contest, extension: extensionOf(relative), status: "downloaded" as const,
    };
    addSite(item, byFolder.get(folder));
    for (const indexSite of [entry.site, ...entry.alsoFrom ?? []]) addSite(item, byIndexSite.get(indexSite) ?? byId.get(indexSite));
    if (!existing) items.set(key, item);
    for (const url of [entry.url, ...entry.aliases ?? []]) if (url && !byUrl.has(url)) byUrl.set(url, item);
  }

  for (const site of sites) {
    for (const file of scans.get(site.id) ?? []) {
      const existing = byUrl.get(file.url);
      if (existing) {
        addSite(existing, byId.get(site.id));
        existing.label ||= file.label;
        existing.year ??= file.year;
        existing.contest ??= file.contest;
        continue;
      }
      const error = dead[file.url]?.error ?? failures.get(file.url);
      const item: SourceFileSearchItem = {
        key: file.url, url: file.url, label: file.label, name: urlName(file.url), path: "", sites: [byId.get(site.id)!],
        year: file.year, level: file.answersFor ? `${file.answersFor} answers` : file.level, contest: file.contest,
        extension: file.extension || extensionOf(urlName(file.url)), status: dead[file.url] ? "dead" : error === undefined ? "found" : "failed", ...(error !== undefined ? { error } : {}),
      };
      items.set(item.key, item);
      byUrl.set(file.url, item);
    }
  }
  // Contest, year and level the scan or index left out, read from the file's label, name, URL and saved path (the
  // site's name and folder give the contest of a site given to one contest). Display only: the stored data is unchanged.
  const folders = new Map(sites.map(site => [site.id, site.folder]));
  for (const item of items.values()) fillSourceFileFacts(item, [item.label, item.name, item.url && urlName(item.url), item.path],
    [...item.sites.flatMap(site => [site.name, folders.get(site.id)]), item.path.split("/")[0]]);
  return [...items.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.label || a.name).localeCompare(b.label || b.name, undefined, { numeric: true }));
}
