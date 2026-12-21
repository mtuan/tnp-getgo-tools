import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import { syncMissingSourcePdfs, type SourcePdfSyncProgress } from "./source-pdf-sync-service.js";
import { downloadSourceSiteFiles, rescanSourceSites } from "../../source-sites/main/source-site-scan.js";
import type { DownloadFetch, RenderPageLinks } from "../../source-sites/main/browser-page-links.js";
import { readSourcePdfs } from "../../source-sites/main/source-pdf-reading.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";

/**
 * A job with `scanSiteIds` scans those source sites, one with `download` downloads chosen files of one site's
 * last scan, one with `read` reads the downloaded PDFs of some sites (all when none are named), and one with
 * none of these syncs missing source PDFs.
 */
type SourcePdfSyncJob = BackgroundJob & { kind: "source-pdf-sync"; scanSiteIds?: string[]; download?: { siteId: string; urls: string[] }; read?: { siteIds: string[]; contest?: string } };
export type SourceSiteJobRequest = { scan: { siteIds: string[]; label: string } } | { download: { siteId: string; urls: string[]; label: string } }
  | { read: { siteIds: string[]; contest?: string; label: string } };
interface Runtime { paused: boolean; cancelled: boolean; resume?: () => void }
const activeStatuses = ["queued", "running", "paused"];

/** Runs "Sync missing source PDFs" and "Rescan source sites" jobs one at a time and keeps their history in userData. */
export class SourcePdfSyncJobManager {
  private jobs: SourcePdfSyncJob[] = [];
  private loaded: Promise<void> | null = null;
  private persistChain = Promise.resolve();
  private activeJobId: string | null = null;
  private runtimes = new Map<string, Runtime>();

  constructor(private readonly userDataPath: string, private readonly repositoryRoot: () => Promise<string>, private readonly renderPage: RenderPageLinks, private readonly browserFetch: DownloadFetch) {}

  private get filePath() { return path.join(this.userDataPath, "source-pdf-sync-jobs.json"); }
  private interrupted: string[] = [];
  /** Starts again, as new jobs, the scans and downloads that were running when Tools stopped. Call once at startup. */
  async resumeInterrupted() {
    await this.ensureLoaded();
    for (const id of this.interrupted.splice(0)) {
      const job = this.find(id);
      if (!job) continue;
      this.log(job, "system", "GetGo Tools restarted; this job continues as a new job.");
      await this.retry(id);
    }
  }
  private ensureLoaded() { this.loaded ??= this.load(); return this.loaded; }
  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as { jobs?: SourcePdfSyncJob[] };
      this.jobs = (stored.jobs ?? []).slice(0, 50).map((job) => {
        if (!activeStatuses.includes(job.status)) return job;
        // Running or queued scans and downloads start again on their own (saved files are skipped); paused ones wait for Retry.
        if (job.status !== "paused" && (job.scanSiteIds || job.download || job.read)) this.interrupted.push(job.id);
        return { ...job, status: "failed", cancellable: false, retryable: true, error: "Job was interrupted when GetGo Tools stopped.", finishedAt: new Date().toISOString() };
      });
    } catch (cause) {
      this.jobs = [];
      // A history that cannot be read is kept aside, never overwritten with an empty one.
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") await fs.copyFile(this.filePath, `${this.filePath}.unreadable-${Date.now()}`).catch(() => undefined);
    }
    await this.persist();
  }
  private async persist() {
    const contents = JSON.stringify({ jobs: this.jobs.slice(0, 50) }, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      // Written whole and then moved into place, so stopping Tools mid-write never leaves a cut-off history.
      const temporary = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(temporary, contents, "utf8");
      await fs.rename(temporary, this.filePath);
    });
    await this.persistChain;
  }
  private log(job: SourcePdfSyncJob, stream: "system" | "stdout" | "stderr", message: string) {
    job.logs ??= [];
    job.logs.push({ timestamp: new Date().toISOString(), stream, message });
  }
  /**
   * Per site id, whether a queued, running or paused job is scanning it, downloading its files or reading its PDFs
   * ("*": reading every site's PDFs).
   */
  async siteActivities(): Promise<Record<string, "scanning" | "downloading" | "reading">> {
    await this.ensureLoaded();
    const activity: Record<string, "scanning" | "downloading" | "reading"> = {};
    for (const job of this.jobs.filter((item) => activeStatuses.includes(item.status))) {
      for (const id of job.scanSiteIds ?? []) activity[id] = "scanning";
      if (job.download) activity[job.download.siteId] ??= "downloading";
      if (job.read) for (const id of job.read.siteIds.length ? job.read.siteIds : ["*"]) activity[id] ??= "reading";
    }
    return activity;
  }
  async list(): Promise<SourcePdfSyncJob[]> {
    await this.ensureLoaded();
    const jobs = structuredClone(this.jobs);
    // Downloads from before tasks named their file: the file is in the task's "Saved sources/…" detail.
    for (const task of jobs.flatMap(job => job.download ? job.report?.steps ?? [] : []))
      task.resultFile ??= task.details.map(detail => /^(?:Saved|Same file as) (sources\/\S+?)[.;]?(?:\s|$)/.exec(detail)?.[1]).find(Boolean);
    return jobs;
  }
  /** Queues a job; an active job with the same scope is returned instead of a second one. */
  async start(request?: SourceSiteJobRequest): Promise<SourcePdfSyncJob> {
    await this.ensureLoaded();
    const scopeOf = (job: { scanSiteIds?: string[]; download?: { siteId: string; urls: string[] }; read?: { siteIds: string[]; contest?: string } }) => job.scanSiteIds
      ? `scan:${[...job.scanSiteIds].sort().join(",")}` : job.download ? `download:${job.download.siteId}:${[...job.download.urls].sort().join(",")}`
      : job.read ? `read:${job.read.contest ?? ""}:${[...job.read.siteIds].sort().join(",")}` : "";
    const scope = !request ? "" : "scan" in request ? scopeOf({ scanSiteIds: request.scan.siteIds })
      : "read" in request ? scopeOf({ read: request.read }) : scopeOf({ download: request.download });
    const existing = this.jobs.find((job) => activeStatuses.includes(job.status) && scopeOf(job) === scope);
    if (existing) return structuredClone(existing);
    const common = {
      id: randomUUID(), kind: "source-pdf-sync" as const, route: "/v2/topics/source-sites", status: "queued" as const, completed: 0, total: 0,
      progressLabel: "Waiting to start", cancellable: true, pausable: true, retryable: false, createdAt: new Date().toISOString(), logs: [],
    };
    const job: SourcePdfSyncJob = request && "scan" in request
      ? { ...common, name: "Scan source sites", description: request.scan.label, scanSiteIds: request.scan.siteIds }
      : request && "read" in request ? {
        ...common, name: "Read source PDFs", description: request.read.label,
        read: { siteIds: request.read.siteIds, ...(request.read.contest ? { contest: request.read.contest } : {}) },
        route: request.read.contest ? `/v2/topics/contests/${encodeURIComponent(request.read.contest)}`
          : request.read.siteIds.length === 1 ? `/v2/topics/source-sites/${encodeURIComponent(request.read.siteIds[0])}` : "/v2/topics/source-sites",
      }
      : request ? {
        ...common, name: "Download source files", route: `/v2/topics/source-sites/${encodeURIComponent(request.download.siteId)}`,
        description: request.download.label, download: { siteId: request.download.siteId, urls: request.download.urls },
      } : {
      id: randomUUID(), kind: "source-pdf-sync", name: "Sync missing source PDFs",
      description: "Archive Kangaroo papers from Kangaroo Pakistan and matematica.pt, then save source.pdf for IKMC quizzes that have none",
      route: "/jobs", status: "queued", completed: 0, total: 0, progressLabel: "Waiting to start",
      cancellable: true, pausable: true, retryable: false, createdAt: new Date().toISOString(), logs: [],
    };
    this.log(job, "system", `${job.name} queued.`);
    this.jobs.unshift(job);
    await this.persist();
    this.pump();
    return structuredClone(job);
  }
  private pump() {
    if (this.activeJobId) return;
    const next = [...this.jobs].reverse().find((job) => job.status === "queued");
    if (!next) return;
    this.activeJobId = next.id;
    void this.run(next).finally(() => { this.activeJobId = null; this.pump(); });
  }
  private async run(job: SourcePdfSyncJob) {
    const runtime: Runtime = { paused: false, cancelled: false };
    this.runtimes.set(job.id, runtime);
    const checkpoint = async () => {
      if (runtime.paused) await new Promise<void>((resolve) => { runtime.resume = resolve; });
      runtime.resume = undefined;
      if (runtime.cancelled) throw new Error("Source PDF sync was cancelled.");
    };
    job.status = "running"; job.startedAt = new Date().toISOString(); job.progressLabel = "Starting";
    this.log(job, "system", "Source PDF sync started."); await this.persist();
    try {
      const progress: SourcePdfSyncProgress = {
        checkpoint,
        setTotal: async (total, label) => { job.total = Math.max(1, total); job.completed = 0; job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); },
        report: async (label) => { job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); await checkpoint(); },
        warn: async (label) => { this.log(job, "stderr", label); await this.persist(); },
        advance: async (label: string) => { job.completed = Math.min(job.total, job.completed + 1); job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); await checkpoint(); },
        tasks: {
          define: async (tasks) => {
            job.report = {
              operation: "run", component: job.kind, startedAt: job.startedAt ?? job.createdAt, items: [],
              steps: tasks.map(task => createJobTask(task.id, task.label)),
            };
            await this.persist();
          },
          update: async (id, update) => {
            const task = job.report?.steps.find(step => step.id === id);
            if (!task || task.status !== "running") return;
            if (update.completed !== undefined) task.completed = update.completed;
            if (update.total !== undefined) task.total = update.total;
            if (update.detail !== undefined) task.details = update.detail ? [update.detail] : [];
            await this.persist();
          },
          start: async (id) => { const task = job.report?.steps.find(step => step.id === id); if (task) startJobTask(task); await this.persist(); },
          finish: async (id, status, detail, result) => {
            const task = job.report?.steps.find(step => step.id === id);
            if (task) {
              finishJobTask(task, status, detail ? [detail] : []);
              if (result?.file) task.resultFile = result.file;
              if (result?.route) task.resultRoute = result.route;
            }
            await this.persist();
          },
        },
      };
      if (job.scanSiteIds) {
        const totals = await rescanSourceSites(await this.repositoryRoot(), job.scanSiteIds, progress, this.renderPage);
        job.status = "completed"; job.completed = job.total;
        job.progressLabel = `Listed ${totals.found} files; ${totals.notDownloaded} not downloaded yet`;
      } else if (job.read) {
        const totals = await readSourcePdfs(await this.repositoryRoot(), job.read, progress);
        job.status = "completed"; job.completed = job.total;
        job.progressLabel = `Read ${totals.read} PDFs and extracted ${totals.extracted} for import; ${totals.known} were read before, ${totals.failed} failed`;
      } else if (job.download) {
        const totals = await downloadSourceSiteFiles(await this.repositoryRoot(), job.download.siteId, job.download.urls, progress, this.browserFetch);
        job.status = "completed"; job.completed = job.total;
        job.progressLabel = `Downloaded ${totals.downloaded} files; ${totals.duplicates} copies of stored files, ${totals.failed} failed`;
      } else {
        const summary = await syncMissingSourcePdfs(await this.repositoryRoot(), progress);
        job.status = "completed"; job.completed = job.total;
        job.progressLabel = `Archived ${summary.archived} papers; saved ${summary.saved} of ${summary.missing} missing quizzes`;
      }
      this.log(job, "system", "Source PDF sync completed.");
    } catch (cause) {
      if (!runtime.cancelled) {
        job.status = "failed"; job.error = cause instanceof Error ? cause.message : String(cause); job.progressLabel = "Sync failed"; job.retryable = true;
        this.log(job, "stderr", job.error);
      }
    } finally {
      job.finishedAt = new Date().toISOString(); job.cancellable = false; job.pausable = false; this.runtimes.delete(job.id); await this.persist();
    }
  }
  private find(id: string) { return this.jobs.find((item) => item.id === id); }
  async pause(id: string) {
    await this.ensureLoaded(); const job = this.find(id); if (!job || !["queued", "running"].includes(job.status)) return;
    if (job.status === "running") { const runtime = this.runtimes.get(id); if (!runtime) return; runtime.paused = true; }
    job.status = "paused"; job.progressLabel = "Paused"; this.log(job, "system", "Source PDF sync paused."); await this.persist();
  }
  async resume(id: string) {
    await this.ensureLoaded(); const job = this.find(id); if (!job || job.status !== "paused") return;
    const runtime = this.runtimes.get(id);
    if (runtime) { runtime.paused = false; job.status = "running"; runtime.resume?.(); } else job.status = "queued";
    job.progressLabel = "Resuming"; this.log(job, "system", "Source PDF sync resumed."); await this.persist(); this.pump();
  }
  async cancel(id: string) {
    await this.ensureLoaded(); const job = this.find(id); if (!job || !activeStatuses.includes(job.status)) return;
    const runtime = this.runtimes.get(id); if (runtime) { runtime.cancelled = true; runtime.paused = false; runtime.resume?.(); }
    job.status = "cancelled"; job.cancellable = false; job.retryable = true; job.progressLabel = "Cancelled"; job.finishedAt = new Date().toISOString();
    this.log(job, "system", "Source PDF sync cancelled."); await this.persist(); this.pump();
  }
  async retry(id: string) { await this.ensureLoaded(); const job = this.find(id); if (job && ["failed", "cancelled"].includes(job.status)) await this.start(job.scanSiteIds ? { scan: { siteIds: job.scanSiteIds, label: job.description } }
      : job.download ? { download: { ...job.download, label: job.description } }
      : job.read ? { read: { ...job.read, label: job.description ?? "" } } : undefined); }
  async delete(id: string) { await this.ensureLoaded(); const job = this.find(id); if (!job || activeStatuses.includes(job.status)) return; this.jobs = this.jobs.filter((item) => item.id !== id); await this.persist(); }
  async clearFinished() { await this.ensureLoaded(); this.jobs = this.jobs.filter((job) => activeStatuses.includes(job.status)); await this.persist(); }
}
