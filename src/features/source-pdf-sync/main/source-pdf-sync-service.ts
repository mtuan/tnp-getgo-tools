import { constants, promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { resolveContentV2QuizSourcePdf } from "../../topics/repository/content-v2-repository.js";
import { withGroupedContentV3 } from "../../topics/repository/content-source.js";
import {
  archiveRelativePath, choosePaper, classifyPdfLinks, isPdfBytes, kangarooPakistanYearPages, levelFromTopicId, sourcePdfSites,
  type QuizSourceTarget, type SourcePaper,
} from "../domain/source-pdf-sync.js";

export interface SourcePdfSyncProgress {
  checkpoint(): Promise<void>;
  setTotal(total: number, label: string): Promise<void>;
  report(label: string): Promise<void>;
  advance(label: string): Promise<void>;
  warn(label: string): Promise<void>;
  /** Optional per-item tasks, shown as the job's subtasks. */
  tasks?: {
    define(tasks: Array<{ id: string; label: string }>): Promise<void>;
    start(id: string): Promise<void>;
    /** Progress of a running task: bytes or steps done of a total, and what it is doing now (e.g. a wait). */
    update(id: string, progress: { completed?: number; total?: number; detail?: string }): Promise<void>;
    finish(id: string, status: "completed" | "failed" | "skipped", detail?: string, result?: { file?: string; route?: string }): Promise<void>;
  };
}

export interface SourcePdfSyncSummary { missing: number; archived: number; saved: number; notFound: number; failed: number }

const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) GetGoTools/1.0 Safari/537.36";

export async function fetchWithTimeout(url: string, accept: string, timeoutMs = 45_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { accept, "user-agent": userAgent }, redirect: "follow", signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } catch (cause) {
    throw new Error(`${url}: ${cause instanceof Error ? (cause.name === "AbortError" ? "timed out" : cause.message) : String(cause)}`);
  } finally { clearTimeout(timer); }
}
export const fetchHtml = async (url: string) => (await fetchWithTimeout(url, "text/html")).text();

const exists = (file: string) => fs.access(file).then(() => true, () => false);

async function folders(directory: string): Promise<string[]> {
  return (await fs.readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  })).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
}

/** Quizzes in content-v2 IKMC topics with no source.pdf in content-v2 or in their migrated content-v3 folder. */
export async function findQuizzesMissingSourcePdf(root: string): Promise<{ targets: QuizSourceTarget[]; skipped: string[] }> {
  const topicsRoot = path.join(root, "content-v2", "topics");
  const targets: QuizSourceTarget[] = [];
  const skipped: string[] = [];
  for (const topicId of await folders(topicsRoot)) {
    const level = levelFromTopicId(topicId);
    if (!level) continue;
    for (const quizId of await folders(path.join(topicsRoot, topicId, "quizzes"))) {
      const key = `${topicId}/${quizId}`;
      let quiz: { title?: string; year?: string | number; deprecated?: boolean };
      try { quiz = JSON.parse(await fs.readFile(path.join(topicsRoot, topicId, "quizzes", quizId, "quiz.json"), "utf8")); }
      catch { skipped.push(`${key}: quiz.json could not be read.`); continue; }
      if (quiz.deprecated === true) continue;
      if (await resolveContentV2QuizSourcePdf(root, topicId, quizId)) continue;
      const inV3 = await withGroupedContentV3(root, () => resolveContentV2QuizSourcePdf(root, topicId, quizId)).catch(() => null);
      if (inV3) continue;
      const title = String(quiz.title ?? quizId);
      if (/\bmock\b/i.test(title)) { skipped.push(`${key} (${title}): mock paper, not on the source sites.`); continue; }
      const year = Number(quiz.year ?? /-(\d{4})-/.exec(quizId)?.[1]);
      if (!Number.isInteger(year)) { skipped.push(`${key}: quiz has no year.`); continue; }
      targets.push({ topicId, quizId, title, year, level, euro: /\beuro\b/i.test(title) });
    }
  }
  return { targets, skipped };
}

/**
 * Reads Kangaroo Pakistan and matematica.pt. A site that fails is logged and left out.
 * kangaroopakistan.org/ikmc is not read: its past papers sit behind an account.
 */
export async function collectSourcePapers(progress: SourcePdfSyncProgress): Promise<SourcePaper[]> {
  const papers: SourcePaper[] = [];
  try {
    await progress.report("Reading Kangaroo Pakistan past papers");
    const pages = kangarooPakistanYearPages(await fetchHtml(sourcePdfSites.kangarooPakistanIndex), sourcePdfSites.kangarooPakistanIndex);
    for (const page of pages) {
      await progress.checkpoint();
      try { papers.push(...classifyPdfLinks(await fetchHtml(page.url), page.url, "kangaroo-pakistan", page.year)); }
      catch (cause) { await progress.warn(`Kangaroo Pakistan ${page.year} page failed: ${cause instanceof Error ? cause.message : String(cause)}`); }
    }
    await progress.report(`Kangaroo Pakistan: ${pages.length} year pages, ${papers.length} papers`);
  } catch (cause) { await progress.warn(`Kangaroo Pakistan could not be read: ${cause instanceof Error ? cause.message : String(cause)}`); }

  try {
    await progress.report("Reading matematica.pt Kangaroo questions");
    const found = classifyPdfLinks(await fetchHtml(sourcePdfSites.matematicaIndex), sourcePdfSites.matematicaIndex, "matematica-pt");
    papers.push(...found);
    await progress.report(`matematica.pt: ${found.length} papers`);
  } catch (cause) { await progress.warn(`matematica.pt could not be read: ${cause instanceof Error ? cause.message : String(cause)}`); }

  return papers;
}

async function questionCount(root: string, target: QuizSourceTarget): Promise<number | null> {
  try {
    const quiz = JSON.parse(await fs.readFile(path.join(root, "content-v2", "topics", target.topicId, "quizzes", target.quizId, "quiz.json"), "utf8"));
    return Number(quiz?.marketplace?.questionCount) || null;
  } catch { return null; }
}

export interface SourceArchiveEntry { year: number; level: string; site: string; url: string; file: string; bytes: number }

const archiveIndexPath = (root: string) => path.join(root, "sources", "ikmc", "index.json");

async function readArchiveIndex(root: string): Promise<SourceArchiveEntry[]> {
  try {
    const value = JSON.parse(await fs.readFile(archiveIndexPath(root), "utf8"));
    return Array.isArray(value) ? value : Array.isArray(value?.files) ? value.files : [];
  } catch { return []; }
}

/** An index entry's file may be relative to the repository or to sources/ikmc. Returns it relative to the repository. */
async function archivedFile(root: string, entry: SourceArchiveEntry | undefined): Promise<string | null> {
  if (!entry?.file) return null;
  for (const candidate of [entry.file, path.join("sources", "ikmc", entry.file)])
    if (!path.isAbsolute(candidate) && !candidate.startsWith("..") && await exists(path.join(root, candidate))) return candidate;
  return null;
}

async function writeArchiveIndex(root: string, entries: SourceArchiveEntry[]) {
  const sorted = [...entries].sort((a, b) => a.year - b.year || a.file.localeCompare(b.file));
  await fs.mkdir(path.dirname(archiveIndexPath(root)), { recursive: true });
  await fs.writeFile(archiveIndexPath(root), `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
}

/**
 * Mirrors every paper and answer key from the source sites into sources/ikmc/<year>/, then fills each
 * IKMC quiz that has no source.pdf from that archive. A URL already in the archive is never downloaded again,
 * and no existing file is overwritten.
 */
export async function syncMissingSourcePdfs(root: string, progress: SourcePdfSyncProgress): Promise<SourcePdfSyncSummary> {
  await progress.report("Finding IKMC quizzes without source.pdf");
  const { targets, skipped } = await findQuizzesMissingSourcePdf(root);
  for (const line of skipped) await progress.warn(line);
  await progress.report(`${targets.length} IKMC quizzes have no source.pdf`);

  const papers = await collectSourcePapers(progress);
  if (!papers.length) throw new Error("No papers could be read from any source site.");

  // 1. Archive: download only URLs whose archive file is missing.
  const index = await readArchiveIndex(root);
  const byUrl = new Map(index.map((entry) => [entry.url, entry]));
  const unique = [...new Map(papers.map((paper) => [paper.url, paper])).values()];
  const pending: SourcePaper[] = [];
  // Two URLs that classify the same (e.g. two Cadet links on one page) must not share a file.
  const claimed = new Map<string, string>(index.map((entry) => [entry.file, entry.url]));
  const fileFor = (paper: SourcePaper) => {
    const base = archiveRelativePath(paper);
    const owner = claimed.get(base);
    const file = owner && owner !== paper.url ? base.replace(/\.pdf$/i, `-${createHash("sha1").update(paper.url).digest("hex").slice(0, 8)}.pdf`) : base;
    claimed.set(file, paper.url);
    return file;
  };
  const files = new Map<string, string>();
  for (const paper of unique) {
    const known = byUrl.get(paper.url);
    const knownFile = await archivedFile(root, known);
    if (known && knownFile) { known.file = knownFile; continue; }
    const file = fileFor(paper);
    files.set(paper.url, file);
    if (await exists(path.join(root, file))) {
      const entry = { year: paper.year, level: paper.level, site: paper.site, url: paper.url, file, bytes: (await fs.stat(path.join(root, file))).size };
      if (known) index.splice(index.indexOf(known), 1);
      index.push(entry); byUrl.set(paper.url, entry);
      continue;
    }
    pending.push(paper);
  }
  await progress.setTotal(pending.length + targets.length, `${unique.length} papers listed; ${pending.length} not archived yet`);
  let archived = 0;
  for (const paper of pending) {
    await progress.checkpoint();
    const file = files.get(paper.url)!;
    try {
      const data = new Uint8Array(await (await fetchWithTimeout(paper.url, "application/pdf", 120_000)).arrayBuffer());
      if (!isPdfBytes(data)) throw new Error("the download is not a PDF");
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), data, { flag: "wx" });
      const entry = { year: paper.year, level: paper.level, site: paper.site, url: paper.url, file, bytes: data.byteLength };
      const stale = byUrl.get(paper.url); if (stale) index.splice(index.indexOf(stale), 1);
      index.push(entry); byUrl.set(paper.url, entry); archived += 1;
      await writeArchiveIndex(root, index);
      await progress.advance(`Archived ${file} from ${paper.url}.`);
    } catch (cause) {
      await progress.warn(`Could not archive ${paper.url}: ${cause instanceof Error ? cause.message : String(cause)}`);
      await progress.advance(`Skipped ${file}.`);
    }
  }
  await writeArchiveIndex(root, index);

  // 2. Quizzes: copy from the archive.
  const summary: SourcePdfSyncSummary = { missing: targets.length, archived, saved: 0, notFound: 0, failed: 0 };
  const plainCounts = new Map<string, number>();
  for (const target of targets) if (!target.euro) plainCounts.set(`${target.level}/${target.year}`, (plainCounts.get(`${target.level}/${target.year}`) ?? 0) + 1);
  for (const target of targets) {
    await progress.checkpoint();
    const key = `${target.topicId}/${target.quizId} (${target.title})`;
    const shared = plainCounts.get(`${target.level}/${target.year}`) ?? 0;
    if (!target.euro && shared > 1) {
      summary.notFound += 1;
      await progress.advance(`${key}: not filled, because ${shared} quizzes share ${target.level} ${target.year}; add it by hand from the archive.`);
      continue;
    }
    const choice = choosePaper(target, papers);
    if ("skip" in choice) { summary.notFound += 1; await progress.advance(`${key}: not found, because ${choice.skip}.`); continue; }
    const entry = byUrl.get(choice.paper.url);
    try {
      if (!entry) throw new Error(`${choice.paper.url} is not in the archive`);
      const destination = path.join(root, "content-v2", "topics", target.topicId, "quizzes", target.quizId, "source.pdf");
      if (await exists(destination)) { await progress.advance(`${key}: source.pdf appeared meanwhile; left as is.`); continue; }
      await fs.copyFile(path.join(root, entry.file), destination, constants.COPYFILE_EXCL);
      summary.saved += 1;
      const count = await questionCount(root, target);
      await progress.advance(`${key}: saved ${entry.file}${count ? ` (quiz has ${count} questions; check it matches the paper)` : ""}.`);
    } catch (cause) {
      summary.failed += 1;
      await progress.warn(`${key}: ${cause instanceof Error ? cause.message : String(cause)}`);
      await progress.advance(`${key}: failed.`);
    }
  }
  await progress.report(`Archived ${archived} new papers. Quizzes: saved ${summary.saved}, not found ${summary.notFound}, failed ${summary.failed} of ${summary.missing}.`);
  return summary;
}
