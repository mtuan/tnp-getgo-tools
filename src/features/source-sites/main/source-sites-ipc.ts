import { shell, type IpcMain } from "electron";
import type { DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import type { SourcePdfSyncJobManager } from "../../source-pdf-sync/main/source-pdf-sync-jobs.js";
import {
  archiveFolders, createSourceSite, deleteSourceSite, readArchiveIndex, readScanResult, readSourceSites, refreshFolderSource, setDeadLink, updateSourceSite,
} from "./source-sites-repository.js";

/** Every link Tools found or stored for the source sites: start pages, scanned files and archived files' links. */
async function knownSourceUrls(root: string) {
  const sites = await readSourceSites(root);
  const urls = new Set(sites.map(site => site.url).filter(Boolean));
  for (const site of sites) for (const file of (await readScanResult(root, site.id))?.files ?? []) urls.add(file.url);
  for (const folder of await archiveFolders(root))
    for (const entry of await readArchiveIndex(root, folder)) for (const url of [entry.url, ...entry.aliases ?? []]) if (url) urls.add(url);
  return urls;
}
import { addSourceFileVocabulary, saveManualFileFacts } from "./source-file-facts-repository.js";
import { sourceSiteDetail, sourceSiteOverviews } from "./source-site-status.js";
import { isFolderSite } from "../domain/source-sites.js";
import { loadSourceFileSearchIndex } from "./source-file-search-index.js";

/** Source site list, editor, rescan jobs and per-file conversion status for /v2/topics/source-sites. */
export function registerSourceSitesIpc(ipcMain: IpcMain, repositoryRoot: () => Promise<string>, scanJobs: SourcePdfSyncJobManager,
  importJobs: () => Promise<DynamicQuestionAiJob[]>) {
  ipcMain.handle("source-sites:list", async () => ({
    sites: await sourceSiteOverviews(await repositoryRoot(), await importJobs()), activity: await scanJobs.siteActivities(),
  }));
  ipcMain.handle("source-sites:get", async (_event, id: unknown) => {
    const activity = await scanJobs.siteActivities();
    return { ...await sourceSiteDetail(await repositoryRoot(), id, await importJobs()), activity: activity[String(id)] ?? activity["*"] };
  });
  // Every file of every site, for the search on the Source sites page; the page loads it once and searches it itself.
  ipcMain.handle("source-sites:all-files", async () => loadSourceFileSearchIndex(await repositoryRoot(), await scanJobs.list()));
  ipcMain.handle("source-sites:create", async (_event, input: unknown) => createSourceSite(await repositoryRoot(), input));
  ipcMain.handle("source-sites:update", async (_event, id: unknown, input: unknown) => updateSourceSite(await repositoryRoot(), id, input));
  ipcMain.handle("source-sites:delete", async (_event, id: unknown) => deleteSourceSite(await repositoryRoot(), id));
  ipcMain.handle("source-sites:rescan", async (_event, ids: unknown) => {
    const root = await repositoryRoot();
    const sites = await readSourceSites(root);
    const chosen = Array.isArray(ids) ? sites.filter(site => ids.includes(site.id)) : [];
    if (!chosen.length) throw new Error("Choose at least one site to rescan.");
    // A local folder has nothing to download: Refresh lists its PDFs right away.
    for (const site of chosen.filter(isFolderSite)) await refreshFolderSource(root, site);
    const web = chosen.filter(site => !isFolderSite(site));
    if (!web.length) return;
    await scanJobs.start({ scan: { siteIds: web.map(site => site.id), label: web.map(site => site.name).join(", ") } });
  });
  ipcMain.handle("source-sites:download", async (_event, id: unknown, urls: unknown) => {
    const site = (await readSourceSites(await repositoryRoot())).find(item => item.id === id);
    if (!site) throw new Error("This site no longer exists.");
    if (isFolderSite(site)) throw new Error("A local folder has nothing to download.");
    if (!Array.isArray(urls) || !urls.length || urls.some(url => typeof url !== "string")) throw new Error("Choose at least one file to download.");
    const unique = [...new Set(urls as string[])];
    // One file is chosen by hand, so it is tried even when its link was dead before; Download all leaves those out.
    if (unique.length === 1) await setDeadLink(await repositoryRoot(), unique[0]);
    await scanJobs.start({ download: { siteId: site.id, urls: unique, label: `${unique.length} ${unique.length === 1 ? "file" : "files"} from ${site.name}` } });
  });
  // Reads source PDFs in a job: the chosen sites' (every site's when none are given), or those one contest needs.
  ipcMain.handle("source-sites:read-pdfs", async (_event, ids: unknown, contest: unknown) => {
    if (typeof contest === "string" && contest) {
      if (!/^[A-Za-z0-9 ._-]{1,60}$/.test(contest)) throw new Error("Invalid contest.");
      await scanJobs.start({ read: { siteIds: [], contest: contest.toUpperCase(), label: `${contest} source PDFs` } });
      return;
    }
    const sites = await readSourceSites(await repositoryRoot());
    const chosen = Array.isArray(ids) && ids.length ? sites.filter(site => ids.includes(site.id)) : [];
    if (Array.isArray(ids) && ids.length && !chosen.length) throw new Error("This site no longer exists.");
    await scanJobs.start({ read: { siteIds: chosen.map(site => site.id), label: chosen.length ? chosen.map(site => site.name).join(", ") : "All source sites" } });
  });
  // Sets (or with null, clears) the facts someone set by hand for one file or one exam of a PDF.
  ipcMain.handle("source-sites:file-facts:save", async (_event, key: unknown, facts: unknown) => saveManualFileFacts(await repositoryRoot(), key, facts));
  // Adds a value to the dropdowns: a contest, or a grade, round or region of a contest.
  ipcMain.handle("source-sites:vocabulary:add", async (_event, fact: unknown, contest: unknown, value: unknown) =>
    addSourceFileVocabulary(await repositoryRoot(), fact, contest, value));
  ipcMain.handle("source-sites:open-url", async (_event, url: unknown) => {
    const root = await repositoryRoot();
    // Only links Tools itself found are opened: a site's start page, a file of its last scan, or a stored file's
    // original link. The renderer cannot open arbitrary URLs.
    if (typeof url !== "string" || !/^https?:\/\//i.test(url) || !(await knownSourceUrls(root)).has(url))
      throw new Error("Only a source site's pages and the files Tools found on them can be opened.");
    await shell.openExternal(url);
  });
}
