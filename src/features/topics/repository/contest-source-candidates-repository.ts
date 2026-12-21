import { archiveFolders, readArchiveIndex, readScanResult, readSourceSites } from "../../source-sites/main/source-sites-repository.js";
import type { SourceCandidateFile } from "../domain/contest-source-candidates.js";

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
  return files;
}
