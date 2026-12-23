import { archiveFolders, readArchiveIndex, readScanResult, readSourceSites } from "../../source-sites/main/source-sites-repository.js";
import { readManualFileFacts } from "../../source-sites/main/source-file-facts-repository.js";
import { examFiles, manualFactsFor, sourceFileFacts, type SourceCandidateFile } from "../domain/contest-source-candidates.js";
import { pdfOutline, type PdfContents } from "../domain/source-pdf-exams.js";
import { cachedPdfContents } from "./source-pdf-contents-cache.js";

/**
 * Every file the source sites stored (each archive folder's index.json) or found on their last scan and did not
 * store, for matching against a contest's missing slots. Paths are relative to sources/, as the archive import takes them.
 */
export async function readSourceCandidateFiles(root: string): Promise<SourceCandidateFile[]> {
  const sites = await readSourceSites(root);
  const byIndexSite = new Map(sites.map(site => [site.indexSite, site]));
  const files: SourceCandidateFile[] = [];
  const stored = new Set<string>();
  for (const folder of await archiveFolders(root)) {
    for (const entry of await readArchiveIndex(root, folder)) {
      const site = byIndexSite.get(entry.site);
      const file = entry.file.replace(/\\/g, "/").replace(/^sources\//, "");
      if (file.split("/").includes("..")) continue;
      for (const url of [entry.url, ...entry.aliases ?? []]) if (url) stored.add(url);
      files.push({
        siteId: site?.id ?? entry.site, siteName: site?.name ?? entry.site, url: entry.url, path: file.startsWith(`${folder}/`) ? file : `${folder}/${file}`,
        folder, ...(entry.label ? { label: entry.label } : {}), ...(entry.year ? { year: entry.year } : {}), ...(entry.level ? { level: entry.level } : {}), ...(entry.round ? { round: entry.round } : {}),
        ...(entry.contest ? { contest: entry.contest } : {}), ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
        ...(site ? {} : { noSitePage: true as const }),
      });
    }
  }
  for (const site of sites) {
    for (const found of (await readScanResult(root, site.id))?.files ?? []) {
      if (stored.has(found.url)) continue;
      files.push({
        siteId: site.id, siteName: site.name, url: found.url, folder: site.folder, label: found.label,
        ...(found.year ? { year: found.year } : {}), ...(found.answersFor ? { level: "answers" } : found.level ? { level: found.level } : {}),
        ...(found.contest ? { contest: found.contest } : {}),
      });
    }
  }
  const manual = await readManualFileFacts(root);
  return (await withPdfContents(root, files)).map(file => {
    const facts = manualFactsFor(manual, file);
    return facts ? { ...file, manual: facts } : file;
  });
}

/**
 * One read per document, by its hash: identical PDFs read at different times (or only one of them read) would give
 * their exams different pages, and each would be listed as a paper of its own. A whole read wins over a partial one,
 * then the newest summary.
 */
export function sharedReads(files: SourceCandidateFile[], contents: Map<string, PdfContents>): Map<string, PdfContents> {
  const shared = new Map<string, PdfContents>();
  const better = (a: PdfContents, b: PdfContents) => Number(Boolean(b.partial)) - Number(Boolean(a.partial)) || Number(Boolean(b.upgraded)) - Number(Boolean(a.upgraded));
  for (const file of files) {
    const read = file.path ? contents.get(file.path) : undefined;
    if (!file.sha256 || !read) continue;
    const kept = shared.get(file.sha256);
    if (!kept || better(read, kept) > 0) shared.set(file.sha256, read);
  }
  return shared;
}

/**
 * Files whose PDF was read get its title; a PDF that holds several exams becomes one file per exam, with its pages
 * and heading, so each exam is catalogued and matched on its own.
 */
async function withPdfContents(root: string, files: SourceCandidateFile[]): Promise<SourceCandidateFile[]> {
  const contents = await cachedPdfContents(root, files.flatMap(file => file.path ? [file.path] : []), true);
  const shared = sharedReads(files, contents);
  return files.flatMap(file => {
    const read = (file.sha256 ? shared.get(file.sha256) : undefined) ?? (file.path ? contents.get(file.path) : undefined);
    if (!read) return [file];
    const outline = pdfOutline(read);
    const titled = { ...file, ...(outline.title ? { documentTitle: outline.title } : {}), ...(read.partial ? { partlyRead: true } : {}) };
    return outline.exams.length && !read.partial ? examFiles(titled, outline.exams) : [titled];
  });
}

/** A PDF to read: all its pages, or only the first ones (`firstPages`) to learn what it is. */
export interface PdfReadRequest { file: string; firstPages?: number }

/** Pages read from a PDF of no known contest: enough for its title page. */
export const identifyPages = 2;

/**
 * The stored PDFs worth reading for a contest: its files whose name leaves the year or level unknown, and its
 * compilations, read whole; files of no known contest from the sites that carry the contest's papers, only their
 * first pages, then whole once their title names the contest.
 */
export function pdfsToRead(contest: string, files: SourceCandidateFile[]): PdfReadRequest[] {
  const wanted = contest.toUpperCase();
  const requests = new Map<string, PdfReadRequest>();
  const facts = files.filter(file => file.path?.toLowerCase().endsWith(".pdf") && !file.pages).map(file => ({ file, facts: sourceFileFacts(file) }));
  const sites = new Set(facts.filter(item => item.facts.contest === wanted).map(item => item.file.siteId));
  for (const { file, facts: read } of facts) {
    if (read.kind === "answers" || read.kind === "other") continue;
    const unread = !file.documentTitle || file.partlyRead;
    if (read.contest === wanted && unread && (file.partlyRead || !read.year || !read.level || read.kind === "compilation")) requests.set(file.path!, { file: file.path! });
    else if (!read.contest && !file.documentTitle && sites.has(file.siteId)) requests.set(file.path!, { file: file.path!, firstPages: identifyPages });
  }
  return [...requests.values()];
}
