import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob } from "../../../shared/domain/models.js";
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js";
import { vietnamToday } from "../domain/contest-schedule.js";
import type { ContestScheduleRepository } from "../repository/contest-schedule-repository.js";
import { checkContestSchedule, type ScheduleCheckServices } from "./contest-schedule-check.js";

type ScheduleJob = BackgroundJob & { kind: "contest-schedule" };
interface Services extends Pick<ScheduleCheckServices, "readPage"> {
  ask(prompt: string, schema: Record<string, unknown>): { result: Promise<unknown>; cancel(): void };
  isOnline(): boolean;
}
const isActive = (job: BackgroundJob) => job.status === "queued" || job.status === "running";
const keptJobs = 20;

/** The "Check contest dates" jobs: one at a time, a task per contest, their history kept in userData. */
export class ContestScheduleJobManager {
  private jobs: ScheduleJob[] = [];
  private loaded: Promise<void> | null = null;
  private writes = Promise.resolve();
  private running: { id: string; cancelled: boolean; cancel?: () => void } | null = null;

  constructor(private readonly userDataPath: string, readonly repository: ContestScheduleRepository, private readonly services: Services) {}

  private get filePath() { return path.join(this.userDataPath, "contest-schedule-jobs.json"); }
  private ensureLoaded() { this.loaded ??= this.load(); return this.loaded; }
  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as { jobs?: ScheduleJob[] };
      // A check cut off by a restart is not counted as today's, so the daily timer starts a new one.
      this.jobs = (stored.jobs ?? []).map(job => isActive(job) ? { ...job, status: "failed", error: "GetGo Tools restarted during this check.",
        progressLabel: "Interrupted", finishedAt: new Date().toISOString(), cancellable: false, retryable: true } : job);
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") await fs.copyFile(this.filePath, `${this.filePath}.unreadable-${Date.now()}`).catch(() => undefined);
    }
  }
  private async persist() {
    const contents = JSON.stringify({ jobs: this.jobs.slice(0, keptJobs) }, null, 2);
    this.writes = this.writes.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      const temporary = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(temporary, contents, "utf8");
      await fs.rename(temporary, this.filePath);
    }).catch(cause => console.error("Could not save the contest date checks", cause));
    await this.writes;
  }
  async list(): Promise<ScheduleJob[]> { await this.ensureLoaded(); return structuredClone(this.jobs); }

  /** Starts a check, or returns the one already running. */
  async start(description = "Started from the Schedule tab"): Promise<ScheduleJob> {
    await this.ensureLoaded();
    const active = this.jobs.find(isActive);
    if (active) return structuredClone(active);
    const job: ScheduleJob = {
      id: randomUUID(), kind: "contest-schedule", name: "Check contest dates", description, route: "/v2/topics/contests?tab=schedule",
      status: "queued", completed: 0, total: 0, progressLabel: "Waiting to start", cancellable: true, pausable: false, retryable: false,
      createdAt: new Date().toISOString(), logs: [],
    };
    this.jobs = [job, ...this.jobs].slice(0, keptJobs);
    const started = structuredClone(job);
    void this.run(job);
    return started;
  }
  /** Starts today's check when none has ended today. Offline it waits, so a day without internet makes no failed jobs. */
  async startIfDue(): Promise<void> {
    if (!this.services.isOnline() || !await this.repository.isDue()) return;
    await this.start("Daily check");
  }

  private async run(job: ScheduleJob) {
    const runtime: NonNullable<typeof this.running> = { id: job.id, cancelled: false };
    this.running = runtime;
    const task = (contest: string) => job.report?.steps.find(step => step.id === contest);
    job.status = "running"; job.startedAt = new Date().toISOString(); job.progressLabel = "Reading the contests' pages";
    try {
      await this.persist();
      const totals = await checkContestSchedule({
        repository: this.repository, readPage: this.services.readPage, today: vietnamToday(),
        ask: async (prompt, schema) => {
          job.progressLabel = "Comparing the dates on changed pages";
          await this.persist();
          const request = this.services.ask(prompt, schema);
          runtime.cancel = request.cancel;
          return request.result.finally(() => { runtime.cancel = undefined; });
        },
      }, {
        checkpoint: () => { if (runtime.cancelled) throw new Error("Cancelled."); },
        define: async contests => {
          job.total = contests.length;
          job.report = { operation: "run", component: job.kind, startedAt: job.startedAt!, items: [], steps: contests.map(contest => createJobTask(contest, contest)) };
          await this.persist();
        },
        start: async contest => { const step = task(contest); if (step) startJobTask(step); await this.persist(); },
        finish: async (contest, status, detail) => {
          const step = task(contest);
          if (step) finishJobTask(step, status, [detail]);
          job.completed += 1;
          await this.persist();
        },
      });
      const failedAll = totals.failed > 0 && totals.checked === 0;
      job.status = failedAll ? "failed" : "completed";
      job.progressLabel = `${totals.changes.length} dates changed; ${totals.checked} contests checked, ${totals.failed} failed; ${totals.requests} AI requests`;
      if (failedAll) job.error = job.report?.steps.find(step => step.status === "failed")?.details[0] ?? "No contest could be checked.";
    } catch (cause) {
      if (!runtime.cancelled) { job.status = "failed"; job.error = cause instanceof Error ? cause.message : String(cause); job.progressLabel = "Check failed"; }
    } finally {
      if (runtime.cancelled) { job.status = "cancelled"; job.progressLabel = "Cancelled"; }
      job.finishedAt = new Date().toISOString(); job.cancellable = false; job.retryable = job.status !== "completed";
      this.running = null;
      // Whatever its end, it was today's check: a failing one is not started over and over.
      await this.repository.finishRun(job.finishedAt).catch(cause => console.error("Could not save the contest date check", cause));
      await this.persist();
    }
  }
  async cancel(id: string) {
    if (this.running?.id !== id) return;
    this.running.cancelled = true;
    this.running.cancel?.();
  }
  async pause(_id: string) { /* A check takes a minute or two; it can only be cancelled. */ }
  async resume(_id: string) { /* See pause. */ }
  async retry(id: string) { await this.ensureLoaded(); const job = this.jobs.find(item => item.id === id); if (job?.retryable) await this.start(job.description); }
  async delete(id: string) { await this.ensureLoaded(); this.jobs = this.jobs.filter(job => job.id !== id || isActive(job)); await this.persist(); }
  async clearFinished() { await this.ensureLoaded(); this.jobs = this.jobs.filter(isActive); await this.persist(); }
}
