import type { BackgroundJob } from "../../../shared/domain/models.js";
import { buildSourceFileSearchIndex, type SourceFileSearchItem } from "../domain/source-file-search.js";
import { kangarooArchiveFolder, type FoundSourceFile } from "../domain/source-sites.js";
import { archiveFolders, indexedFile, readArchiveIndex, readDeadLinks, readScanResult, readSourceSites } from "./source-sites-repository.js";

/** A source site job as the job manager lists it: a download names its URLs, one task per URL. */
export type SourceSiteJobRecord = Pick<BackgroundJob, "createdAt" | "report"> & { download?: { siteId: string; urls: string[] } };

/** Per URL, why its latest download failed: the newest download job task for each URL decides. */
export function downloadFailures(jobs: SourceSiteJobRecord[]): Map<string, string> {
  const latest = new Map<string, { status: string; detail?: string }>();
  for (const job of [...jobs].filter(item => item.download).sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    for (const step of job.report?.steps ?? []) if (["completed", "failed"].includes(step.status)) latest.set(step.id, { status: step.status, detail: step.details.at(-1) });
  return new Map([...latest].filter(([, task]) => task.status === "failed").map(([url, task]) => [url, task.detail ?? ""]));
}

/**
 * Every file of every source site for the search on the Source sites page: the last scan of each site and every
 * archive index under sources/. Reads only JSON and checks that stored files exist; no file is hashed.
 */
export async function loadSourceFileSearchIndex(root: string, jobs: SourceSiteJobRecord[] = []): Promise<SourceFileSearchItem[]> {
  const sites = await readSourceSites(root);
  const scans = new Map<string, FoundSourceFile[]>();
  for (const site of sites) scans.set(site.id, (await readScanResult(root, site.id))?.files ?? []);
  const stored: Array<{ folder: string; entry: Awaited<ReturnType<typeof readArchiveIndex>>[number]; path: string | null }> = [];
  for (const folder of new Set([kangarooArchiveFolder, ...await archiveFolders(root)]))
    for (const entry of await readArchiveIndex(root, folder)) stored.push({ folder, entry, path: await indexedFile(root, folder, entry) });
  return buildSourceFileSearchIndex({ sites, scans, stored, failures: downloadFailures(jobs), dead: await readDeadLinks(root) });
}
