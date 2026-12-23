import { promises as fs } from "node:fs";
import path from "node:path";
import type { DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import { groupedContentV3Folders, groupedQuizQuestionsRoute, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { archiveContestFolder, isAnswerKeyFile, planArchiveImport, type ExistingV3Quiz } from "../../source-pdf-sync/domain/source-pdf-sync.js";
import {
  bySiteActivity, fileExtension, isFolderSite, kangarooArchiveFolder, latestTime, type SourceArchiveIndexEntry, type SourceSite, type SourceSiteDetail, type SourceSiteFile, type SourceSiteOverview, type SourceSiteQuizLink,
} from "../domain/source-sites.js";
import { fillSourceFileFacts } from "../domain/source-file-facts.js";
import { fileSha256, saveFileHashCache, useFileHashCache } from "./file-hash.js";
import { archiveFolders, entryOfSite, indexedFile, readArchiveIndex, readDeadLinks, readScanResult, readSourceSites } from "./source-sites-repository.js";
import { withPdfFacts } from "./source-site-pdf-facts.js";
import { readSourceFileVocabulary } from "./source-file-facts-repository.js";
import { isBackupFolder } from "../../content-v3-deploy/main/v3-local-catalog.js";

interface V3Quiz extends ExistingV3Quiz { route: string; canonicalSource?: string }
const quizLink = (quiz: V3Quiz): SourceSiteQuizLink => ({ topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title, route: quiz.route });

/** The last part of a URL's path, decoded where it can be. */
const fileName = (url: string) => { try { return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? ""); } catch { return url; } };

const exists = (file: string) => fs.access(file).then(() => true, () => false);

/** Every V3 quiz with the hash of its source.pdf (or of its bundle's canonical source) and its Tools route. */
async function v3Quizzes(root: string): Promise<V3Quiz[]> {
  return withGroupedContentV3(root, async () => {
    const quizzes: V3Quiz[] = [];
    for (const node of groupedContentV3Folders()?.quizzes.values() ?? []) {
      if (!node.parentTopicId) continue;
      // Quizzes in a "… (BACKUP)" folder are old copies: a paper they hold can still be converted again.
      if (path.relative(path.join(root, "content-v3"), node.directory).split(path.sep).some(isBackupFolder)) continue;
      const fields = node.fields as { title?: unknown; year?: unknown };
      const bundle = JSON.parse(await fs.readFile(path.join(node.directory, "source-bundle.json"), "utf8").catch(() => "null"));
      const canonicalSource = typeof bundle?.canonicalSource === "string" ? bundle.canonicalSource.replace(/\\/g, "/") : undefined;
      const canonical = canonicalSource ? path.join(root, canonicalSource) : null;
      const pdf = path.join(node.directory, "source.pdf");
      const source = canonical && await exists(canonical) ? canonical : await exists(pdf) ? pdf : null;
      quizzes.push({
        topicId: node.parentTopicId, quizId: node.id, title: String(fields.title ?? node.id), year: fields.year === "" || fields.year == null ? undefined : Number(fields.year),
        sourceSha256: source ? await fileSha256(source) : undefined, canonicalSource,
        route: groupedQuizQuestionsRoute(root, path.dirname(path.dirname(node.directory)), node.id),
      });
    }
    return quizzes;
  });
}

/** Each V3 topic's folder, relative to the repository: "content-v3/IKMC/ikmc-main-cadet". */
function v3TopicFolders(root: string): Promise<Map<string, string>> {
  return withGroupedContentV3(root, async () => new Map([...groupedContentV3Folders()?.topics ?? []]
    .map(([id, node]) => [id, path.relative(root, node.directory).split(path.sep).join("/")])));
}

/** The newest archive import task for each source file, keyed by repository-relative path. */
function importTasks(jobs: DynamicQuestionAiJob[]) {
  const tasks = new Map<string, { status: string; active: boolean; detail?: string; route?: string }>();
  const imports = jobs.filter(job => job.operation === "archive-v3-import").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const job of imports) {
    const active = ["queued", "running", "paused"].includes(job.status);
    for (const step of job.steps ?? []) tasks.set(step.id, { status: step.status, active, detail: step.details.at(-1), route: step.resultRoute });
  }
  return tasks;
}

/** When each source file (repository-relative path) was last imported: its newest archive import job's time. */
function importTimes(jobs: DynamicQuestionAiJob[]) {
  const times = new Map<string, string>();
  for (const job of jobs) {
    if (job.operation !== "archive-v3-import") continue;
    const at = job.finishedAt ?? job.startedAt ?? job.createdAt;
    for (const step of job.steps ?? []) times.set(step.id, latestTime(times.get(step.id), at)!);
  }
  return times;
}

type Indexes = Map<string, SourceArchiveIndexEntry[]>;

async function readIndexes(root: string): Promise<Indexes> {
  const indexes: Indexes = new Map();
  for (const folder of new Set([kangarooArchiveFolder, ...await archiveFolders(root)])) indexes.set(folder, await readArchiveIndex(root, folder));
  return indexes;
}

/** A site's downloaded files from every archive folder, then the files its last scan listed that are not downloaded. */
async function siteFiles(root: string, site: SourceSite, indexes: Indexes, quizzes: V3Quiz[], jobs: DynamicQuestionAiJob[], topics = new Map<string, string>()): Promise<SourceSiteFile[]> {
  const files: SourceSiteFile[] = [];
  const stored = new Set<string>();
  // A local folder source lists every file in its own folder, whoever added it.
  if (isFolderSite(site)) return (await downloadedFiles(root, site, site.folder, indexes.get(site.folder) ?? [], quizzes, jobs, topics, true))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.path.localeCompare(b.path, undefined, { numeric: true }));
  for (const [folder, index] of indexes) {
    for (const entry of index) for (const url of [entry.url, ...entry.aliases ?? []]) stored.add(url);
    files.push(...await downloadedFiles(root, site, folder, index, quizzes, jobs, topics));
  }
  const scan = await readScanResult(root, site.id);
  const dead = await readDeadLinks(root);
  for (const found of scan?.files ?? []) {
    if (stored.has(found.url)) continue;
    files.push(fillSourceFileFacts({
      key: found.url, path: "", name: found.label || found.url, url: found.url, label: found.label, year: found.year,
      level: found.answersFor ? `${found.answersFor} answers` : found.level, contest: found.contest, bytes: 0, extension: found.extension,
      ...(dead[found.url] ? { status: "dead-link" as const, reason: dead[found.url].error } : { status: "found" as const }),
    }, [found.label, fileName(found.url)], [site.name, site.folder]));
  }
  return files.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.path || a.url).localeCompare(b.path || b.url, undefined, { numeric: true }));
}

async function downloadedFiles(root: string, site: SourceSite, folder: string, index: SourceArchiveIndexEntry[], quizzes: V3Quiz[], jobs: DynamicQuestionAiJob[], topics: Map<string, string>, allEntries = false): Promise<SourceSiteFile[]> {
  const bySha = new Map(quizzes.filter(quiz => quiz.sourceSha256).map(quiz => [quiz.sourceSha256!, quiz]));
  const byCanonical = new Map(quizzes.filter(quiz => quiz.canonicalSource).map(quiz => [quiz.canonicalSource!, quiz]));
  const contestQuizzes: ExistingV3Quiz[] = quizzes.filter(quiz => /-main(?:-|$)/.test(quiz.topicId));
  const takenIds = new Set(quizzes.map(quiz => `${quiz.topicId}/${quiz.quizId}`));
  const routes = new Map(quizzes.map(quiz => [`${quiz.topicId}/${quiz.quizId}`, quizLink(quiz)]));
  const tasks = importTasks(jobs);
  const files: SourceSiteFile[] = [];
  for (const entry of index.filter(item => allEntries || entryOfSite(site, item))) {
    const file = await indexedFile(root, folder, entry);
    if (!file) continue;
    const extension = fileExtension(`file:///${file}`);
    const row: SourceSiteFile = {
      key: file.replace(/^sources\//, ""), path: file.replace(/^sources\//, ""), contest: entry.contest, name: file.split("/").pop() ?? file, url: entry.url, label: entry.label,
      year: entry.year, level: entry.level, ...(entry.round ? { round: entry.round } : {}), bytes: entry.bytes, extension, downloadedAt: entry.downloadedAt, status: "not-convertible",
    };
    files.push(fillSourceFileFacts(row, [row.label, row.name, row.url && fileName(row.url), row.path], [site.name, site.folder, folder]));
    const sha256 = entry.sha256 ?? await fileSha256(path.join(root, file));
    const quiz = byCanonical.get(file) ?? bySha.get(sha256);
    if (quiz) { Object.assign(row, { status: "converted", target: { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title }, route: quiz.route, quizzes: [quizLink(quiz)] }); continue; }
    const task = tasks.get(file);
    if (task?.active && task.status !== "completed") { Object.assign(row, { status: "converting", reason: task.detail }); continue; }
    // Any contest converts, dated or not; only files that are not a question paper PDF are left out.
    const level = entry.level || undefined;
    const generic = site.classification === "generic";
    const reason = extension !== "pdf" ? `Only PDF papers can be converted; this is a ${extension ? `.${extension}` : "non-PDF"} file.`
      : level === "answers" || (generic && isAnswerKeyFile(file, entry.label, folder)) ? "This is an answer key, not a question paper, so it does not become a quiz of its own."
      : level === "other" ? "This file is not a question paper." : undefined;
    if (reason) { row.reason = reason; continue; }
    const plan = planArchiveImport({ contest: folder, ...(entry.year ? { year: entry.year } : {}), level, ...(entry.round ? { round: entry.round } : {}), site: /matematica/.test(entry.site) ? "matematica-pt" : "kangaroo-pakistan", file, sha256, ...(entry.title ? { title: entry.title } : {}), ...(entry.label ? { label: entry.label } : {}), ...(generic ? { generic } : {}) }, contestQuizzes, takenIds);
    if ("skip" in plan) {
      const quizzes = plan.matches.map(match => routes.get(`${match.topicId}/${match.quizId}`)).filter((link): link is SourceSiteQuizLink => Boolean(link));
      Object.assign(row, { status: "covered", reason: plan.skip, quizzes });
      continue;
    }
    // Where the import writes the quiz: the topic's folder when it exists, else the one the import creates.
    const topicFolder = topics.get(plan.import.topicId) ?? `content-v3/${archiveContestFolder(folder)}/${plan.import.topicId}`;
    Object.assign(row, { status: task?.status === "failed" ? "failed" : "ready", target: { ...plan.import, folder: `${topicFolder}/quizzes/${plan.import.quizId}` }, reason: task?.status === "failed" ? task.detail : undefined });
    contestQuizzes.push({ ...plan.import, ...(entry.year ? { year: entry.year } : {}), sourceSha256: sha256 });
  }
  return files;
}

/**
 * File hashes are kept with the saved scan pages (local, out of git), so the pages below hash each V3 source PDF and
 * archive file once, not on every load after a restart.
 */
async function withHashCache<T>(root: string, load: () => Promise<T>): Promise<T> {
  const folder = path.join(root, "sources", "site-scans", "pages");
  await useFileHashCache(path.join(folder, "file-hashes.json"));
  try { return await load(); }
  finally {
    await saveFileHashCache();
    await fs.writeFile(path.join(folder, ".gitignore"), "*\n", "utf8").catch(() => undefined);
  }
}

export function sourceSiteOverviews(root: string, jobs: DynamicQuestionAiJob[]): Promise<SourceSiteOverview[]> {
  return withHashCache(root, () => readOverviews(root, jobs));
}

async function readOverviews(root: string, jobs: DynamicQuestionAiJob[]): Promise<SourceSiteOverview[]> {
  const sites = await readSourceSites(root);
  const quizzes = await v3Quizzes(root);
  const indexes = await readIndexes(root);
  const imported = importTimes(jobs);
  const overviews: SourceSiteOverview[] = [];
  for (const site of sites) {
    const files = await siteFiles(root, site, indexes, quizzes, jobs);
    const found = files.filter(file => file.status === "found").length;
    const lastActivityAt = latestTime(site.lastScan?.at, site.editedAt,
      ...files.flatMap(file => [file.downloadedAt, file.path ? imported.get(`sources/${file.path}`) : undefined]));
    overviews.push({ site, found, files: files.filter(file => file.path).length, converted: files.filter(file => file.status === "converted").length, ready: files.filter(file => file.status === "ready").length, ...(lastActivityAt ? { lastActivityAt } : {}) });
  }
  return overviews.sort(bySiteActivity);
}

export function sourceSiteDetail(root: string, id: unknown, jobs: DynamicQuestionAiJob[]): Promise<SourceSiteDetail> {
  return withHashCache(root, async () => {
    const site = (await readSourceSites(root)).find(item => item.id === id);
    if (!site) throw new Error("This site no longer exists.");
    const files = await siteFiles(root, site, await readIndexes(root), await v3Quizzes(root), jobs, await v3TopicFolders(root));
    return { site, files: await withPdfFacts(root, site, files), vocabulary: await readSourceFileVocabulary(root) };
  });
}
