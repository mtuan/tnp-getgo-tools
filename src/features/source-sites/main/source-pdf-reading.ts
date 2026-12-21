import os from "node:os";
import { pdfsToRead, readSourceCandidateFiles } from "../../topics/repository/contest-source-candidates-repository.js";
import { cachedPdfContents } from "../../topics/repository/source-pdf-contents-cache.js";
import { readPdfContents } from "../../topics/main/source-pdf-contents.js";
import { cacheSourceExtraction } from "../../topics/main/source-pdf-extract-cache.js";
import type { SourcePdfSyncProgress } from "../../source-pdf-sync/main/source-pdf-sync-service.js";

/** How many PDFs are extracted at once: one per spare CPU core, from 2 to 6. */
export const extractionWorkers = () => Math.max(2, Math.min(6, os.availableParallelism() - 2));

/** The downloaded PDFs of the given sites (every site when none are given), each once, by path under sources/. */
export async function downloadedPdfs(root: string, siteIds?: string[]): Promise<string[]> {
  const files = await readSourceCandidateFiles(root);
  return [...new Set(files.filter(file => file.path?.toLowerCase().endsWith(".pdf") && (!siteIds?.length || siteIds.includes(file.siteId)))
    .map(file => file.path!))].sort();
}

/**
 * The "Read source PDFs" job. First it reads each PDF's headings (once, cached): its title and each exam's heading
 * (contest, year, level, round, region), and where a PDF holds several exams, their pages. Then it extracts each PDF
 * in full, as an import does (every page's text, images and drawings), into the local cache, so importing it later
 * reuses that work. With `contest`, only the PDFs that contest needs: its own whose name leaves something unknown
 * and its compilations, and the first pages of unknown files from its sites, then whole those whose title names it.
 */
export async function readSourcePdfs(root: string, scope: { siteIds?: string[]; contest?: string }, progress: SourcePdfSyncProgress): Promise<{ read: number; failed: number; known: number; extracted: number }> {
  let read = 0, failed = 0, known = 0, extracted = 0;
  const whole = new Set<string>();
  const run = async (requests: Array<{ file: string; firstPages?: number }>, label: string) => {
    for (const request of requests) if (!request.firstPages) whole.add(request.file);
    await progress.setTotal(requests.length, label);
    read += await readPdfContents(root, requests, async (file, ok) => {
      if (!ok) { failed += 1; await progress.warn(`Could not read ${file}`); }
      await progress.advance(`${ok ? "Read" : "Skipped"} ${file}`);
    }, extractionWorkers());
  };
  if (scope.contest) {
    for (let pass = 1; pass <= 2; pass += 1) {
      const requests = pdfsToRead(scope.contest, await readSourceCandidateFiles(root));
      await run(requests, `Pass ${pass}: ${requests.length} ${scope.contest} PDFs to read`);
    }
  } else {
    const all = await downloadedPdfs(root, scope.siteIds);
    const cached = await cachedPdfContents(root, all);
    const pending = all.filter(file => !cached.get(file) || cached.get(file)!.partial);
    known = all.length - pending.length;
    all.forEach(file => whole.add(file));
    await run(pending.map(file => ({ file })), `${pending.length} of ${all.length} PDFs to read`);
  }
  // Full extractions for later imports, several PDFs at a time; those saved before are kept. Progress is reported
  // one PDF at a time, so a pause holds every worker at its next report.
  const files = [...whole].sort();
  const workers = extractionWorkers();
  await progress.setTotal(files.length, `Extracting ${files.length} PDFs for import, ${workers} at a time`);
  let reports = Promise.resolve();
  const report = (task: () => Promise<void>) => (reports = reports.then(task));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(workers, files.length) }, async () => {
    while (next < files.length) {
      const file = files[next++];
      try {
        if (await cacheSourceExtraction(root, file) === "extracted") extracted += 1;
        await report(() => progress.advance(`Extracted ${file}`));
      } catch (cause) {
        // A cancel stops every worker; a PDF that could not be extracted is skipped.
        if (/cancelled/i.test(cause instanceof Error ? cause.message : "")) throw cause;
        failed += 1;
        await report(async () => {
          await progress.warn(`Could not extract ${file}: ${cause instanceof Error ? cause.message.split("\n")[0] : String(cause)}`);
          await progress.advance(`Skipped ${file}`);
        });
      }
    }
  }));
  return { read, failed, known, extracted };
}
