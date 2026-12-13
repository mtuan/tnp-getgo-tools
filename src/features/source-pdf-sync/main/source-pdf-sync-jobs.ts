import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import { syncMissingSourcePdfs } from "./source-pdf-sync-service.js";

type SourcePdfSyncJob = BackgroundJob & { kind: "source-pdf-sync" };
interface Runtime { paused: boolean; cancelled: boolean; resume?: () => void }
const activeStatuses = ["queued", "running", "paused"];

/** Runs "Sync missing source PDFs" jobs one at a time and keeps their history in userData. */
export class SourcePdfSyncJobManager {
  private jobs: SourcePdfSyncJob[] = [];
  private loaded: Promise<void> | null = null;
  private persistChain = Promise.resolve();
  private activeJobId: string | null = null;
  private runtimes = new Map<string, Runtime>();

  constructor(private readonly userDataPath: string, private readonly repositoryRoot: () => Promise<string>) {}

  private get filePath() { return path.join(this.userDataPath, "source-pdf-sync-jobs.json"); }
  private ensureLoaded() { this.loaded ??= this.load(); return this.loaded; }
  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as { jobs?: SourcePdfSyncJob[] };
      this.jobs = (stored.jobs ?? []).slice(0, 50).map((job) => activeStatuses.includes(job.status)
        ? { ...job, status: "failed", cancellable: false, retryable: true, error: "Job was interrupted when GetGo Tools stopped.", finishedAt: new Date().toISOString() }
        : job);
    } catch { this.jobs = []; }
    await this.persist();
  }
  private async persist() {
    const contents = JSON.stringify({ jobs: this.jobs.slice(0, 50) }, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      await fs.writeFile(this.filePath, contents, "utf8");
    });
    await this.persistChain;
  }
  private log(job: SourcePdfSyncJob, stream: "system" | "stdout" | "stderr", message: string) {
    job.logs ??= [];
    job.logs.push({ timestamp: new Date().toISOString(), stream, message });
  }
  async list(): Promise<SourcePdfSyncJob[]> { await this.ensureLoaded(); return structuredClone(this.jobs); }
  async start(): Promise<SourcePdfSyncJob> {
    await this.ensureLoaded();
    const existing = this.jobs.find((job) => activeStatuses.includes(job.status));
    if (existing) return structuredClone(existing);
    const job: SourcePdfSyncJob = {
      id: randomUUID(), kind: "source-pdf-sync", name: "Sync missing source PDFs",
      description: "Archive Kangaroo papers from Kangaroo Pakistan and matematica.pt, then save source.pdf for IKMC quizzes that have none",
      route: "/jobs", status: "queued", completed: 0, total: 0, progressLabel: "Waiting to start",
      cancellable: true, pausable: true, retryable: false, createdAt: new Date().toISOString(), logs: [],
    };
    this.log(job, "system", "Source PDF sync queued.");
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
      const summary = await syncMissingSourcePdfs(await this.repositoryRoot(), {
        checkpoint,
        setTotal: async (total, label) => { job.total = Math.max(1, total); job.completed = 0; job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); },
        report: async (label) => { job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); await checkpoint(); },
        warn: async (label) => { this.log(job, "stderr", label); await this.persist(); },
        advance: async (label) => { job.completed = Math.min(job.total, job.completed + 1); job.progressLabel = label; this.log(job, "stdout", label); await this.persist(); await checkpoint(); },
      });
      job.status = "completed"; job.completed = job.total;
      job.progressLabel = `Archived ${summary.archived} papers; saved ${summary.saved} of ${summary.missing} missing quizzes`;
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
  async retry(id: string) { await this.ensureLoaded(); const job = this.find(id); if (job && ["failed", "cancelled"].includes(job.status)) await this.start(); }
  async delete(id: string) { await this.ensureLoaded(); const job = this.find(id); if (!job || activeStatuses.includes(job.status)) return; this.jobs = this.jobs.filter((item) => item.id !== id); await this.persist(); }
  async clearFinished() { await this.ensureLoaded(); this.jobs = this.jobs.filter((job) => activeStatuses.includes(job.status)); await this.persist(); }
}
