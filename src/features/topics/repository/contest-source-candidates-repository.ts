import { archiveFolders, readArchiveIndex, readScanResult, readSourceSites } from "../../source-sites/main/source-sites-repository.js";
import { sourceFileFacts, type SourceCandidateFile } from "../domain/contest-source-candidates.js";
import { pdfOutline } from "../domain/source-pdf-exams.js";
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
        folder, ...(entry.label ? { label: entry.label } : {}), ...(entry.year ? { year: entry.year } : {}), ...(entry.level ? { level: entry.level } : {}),
        ...(entry.contest ? { contest: entry.contest } : {}), ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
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
  return withPdfContents(root, files);
}

/**
 * Files whose PDF was read get its title; a PDF that holds several exams becomes one file per exam, with its pages
 * and heading, so each exam is catalogued and matched on its own.
 */
async function withPdfContents(root: string, files: SourceCandidateFile[]): Promise<SourceCandidateFile[]> {
  const contents = await cachedPdfContents(root, files.flatMap(file => file.path ? [file.path] : []));
  return files.flatMap(file => {
    const read = file.path ? contents.get(file.path) : undefined;
    if (!read) return [file];
    const outline = pdfOutline(read);
    const titled = { ...file, ...(outline.title ? { documentTitle: outline.title } : {}) };
    return outline.exams.length ? outline.exams.map(exam => ({ ...titled, pages: exam.pages, heading: exam.heading })) : [titled];
  });
}

/**
 * The stored PDFs worth reading for a contest: its files whose name leaves the year or level unknown, and its
 * compilations, plus files of no known contest from the sites that carry the contest's papers.
 */
export function pdfsToRead(contest: string, files: SourceCandidateFile[]): string[] {
  const wanted = contest.toUpperCase();
  const facts = files.filter(file => file.path?.toLowerCase().endsWith(".pdf") && !file.documentTitle && !file.pages)
    .map(file => ({ file, facts: sourceFileFacts(file) }));
  const sites = new Set(facts.filter(item => item.facts.contest === wanted).map(item => item.file.siteId));
  return [...new Set(facts.filter(({ file, facts: read }) => read.kind !== "answers" && read.kind !== "other"
    && (read.contest === wanted ? !read.year || !read.level || read.kind === "compilation" : !read.contest && sites.has(file.siteId)))
    .map(item => item.file.path!))];
}
