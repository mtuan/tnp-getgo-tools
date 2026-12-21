import { pdfsToRead, readSourceCandidateFiles } from "../../topics/repository/contest-source-candidates-repository.js";
import { cachedPdfContents } from "../../topics/repository/source-pdf-contents-cache.js";
import { readPdfContents } from "../../topics/main/source-pdf-contents.js";
import type { SourcePdfSyncProgress } from "../../source-pdf-sync/main/source-pdf-sync-service.js";

/** The downloaded PDFs of the given sites (every site when none are given), each once, by path under sources/. */
export async function downloadedPdfs(root: string, siteIds?: string[]): Promise<string[]> {
  const files = await readSourceCandidateFiles(root);
  return [...new Set(files.filter(file => file.path?.toLowerCase().endsWith(".pdf") && (!siteIds?.length || siteIds.includes(file.siteId)))
    .map(file => file.path!))].sort();
}

/**
 * The "Read source PDFs" job: reads every downloaded PDF of the sites that was not read whole yet, for its title
 * and each exam's heading (contest, year, level, round, region), and where a PDF holds several exams, their pages.
 * With `contest`, only the PDFs that contest needs: its own whose name leaves something unknown and its
 * compilations, and the first pages of unknown files from its sites, then whole those whose title names it.
 */
export async function readSourcePdfs(root: string, scope: { siteIds?: string[]; contest?: string }, progress: SourcePdfSyncProgress): Promise<{ read: number; failed: number; known: number }> {
  let read = 0, failed = 0, known = 0;
  const run = async (requests: Array<{ file: string; firstPages?: number }>, label: string) => {
    await progress.setTotal(requests.length, label);
    read += await readPdfContents(root, requests, async (file, ok) => {
      if (!ok) { failed += 1; await progress.warn(`Could not read ${file}`); }
      await progress.advance(`${ok ? "Read" : "Skipped"} ${file}`);
    });
  };
  if (scope.contest) {
    for (let pass = 1; pass <= 2; pass += 1) {
      const requests = pdfsToRead(scope.contest, await readSourceCandidateFiles(root));
      await run(requests, `Pass ${pass}: ${requests.length} ${scope.contest} PDFs to read`);
    }
    return { read, failed, known };
  }
  const all = await downloadedPdfs(root, scope.siteIds);
  const cached = await cachedPdfContents(root, all);
  const pending = all.filter(file => !cached.get(file) || cached.get(file)!.partial);
  known = all.length - pending.length;
  await run(pending.map(file => ({ file })), `${pending.length} of ${all.length} PDFs to read`);
  return { read, failed, known };
}
