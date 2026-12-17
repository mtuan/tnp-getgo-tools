import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { BackgroundJob, DeploymentJobReportStep } from "../../../shared/domain/models.js";
import { createJobTask, finishJobTask, finishPendingJobTasks, startJobTask } from "../../jobs/main/job-task-tracker.js";
import type { WebGitJobOperation, WebGitJobRequest } from "../domain/web-git.js";
import type { LocalWebRuntimeManager } from "./local-web-runtime.js";
import type { WebGitService } from "./web-git.js";

export type WebGitJob = BackgroundJob & { kind: "web-git"; request: WebGitJobRequest; gitOperation: WebGitJobOperation };

type Step = { task: DeploymentJobReportStep; run(): Promise<string[] | void> };
interface Runtime { cancelled: boolean; cancel?: () => void }

const active = (job: BackgroundJob) => ["queued", "running", "paused"].includes(job.status);
/** Git changes run one at a time; AI summaries run beside them, since they only read. */
const lane = (operation: WebGitJobOperation) => operation === "summarize" ? "ai" : "git";

const names: Record<WebGitJobOperation, string> = {
  fetch: "Check Web code for updates",
  pull: "Pull latest Web code",
  switch: "Switch Web branch",
  commit: "Commit and push Web code",
  summarize: "Summarize Web code changes",
};

/** Long git and AI work on the GetGo Web checkout, as background jobs with one task per step. */
export class WebGitJobManager {
  private jobs: WebGitJob[] = [];
  private loaded: Promise<void> | null = null;
  private persistChain = Promise.resolve();
  private readonly running = new Map<string, string>();
  private readonly runtimes = new Map<string, Runtime>();

  constructor(private readonly userDataPath: string, private readonly git: WebGitService, private readonly localhost: LocalWebRuntimeManager) {}

  private get filePath() { return path.join(this.userDataPath, "web-git-jobs.json"); }
  private ensureLoaded() { return this.loaded ??= this.load(); }

  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as { jobs?: WebGitJob[] };
      this.jobs = (stored.jobs ?? []).slice(0, 100).map((job) => active(job)
        ? { ...job, status: "failed", cancellable: false, retryable: true, error: "Job was interrupted when GetGo Tools stopped.", finishedAt: new Date().toISOString() }
        : job);
    } catch { this.jobs = []; }
    await this.persist();
  }

  private async persist() {
    const contents = JSON.stringify({ jobs: this.jobs.slice(0, 100) }, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      await fs.writeFile(this.filePath, contents, "utf8");
    });
    await this.persistChain;
  }

  private log(job: WebGitJob, stream: "system" | "stdout" | "stderr", message: string) {
    (job.logs ??= []).push({ timestamp: new Date().toISOString(), stream, message });
  }

  async list(): Promise<WebGitJob[]> {
    await this.ensureLoaded();
    return structuredClone(this.jobs);
  }

  /** Starts a job, or returns the active one for the same operation. */
  async start(request: WebGitJobRequest): Promise<WebGitJob> {
    await this.ensureLoaded();
    const existing = this.jobs.find((job) => active(job) && job.gitOperation === request.operation);
    if (existing) return structuredClone(existing);
    const job: WebGitJob = {
      id: randomUUID(), kind: "web-git", request: structuredClone(request), gitOperation: request.operation,
      name: names[request.operation], description: this.describe(request), route: "/v2/web",
      status: "queued", completed: 0, total: 0, progressLabel: "Waiting for the previous git job",
      cancellable: true, retryable: false, createdAt: new Date().toISOString(), logs: [],
    };
    this.log(job, "system", `${job.name} queued.`);
    this.jobs.unshift(job);
    await this.persist();
    this.pump();
    return structuredClone(job);
  }

  private describe(request: WebGitJobRequest) {
    if (request.operation === "switch") return `Switch to ${request.branch}`;
    if (request.operation === "commit") return request.files.length ? `${request.files.length} files · ${request.message}` : "Push unpushed commits";
    if (request.operation === "pull") return "Pull new commits from origin";
    if (request.operation === "summarize") return "AI summary of uncommitted changes";
    return "Check origin for new commits and branches";
  }

  private pump() {
    for (const name of ["git", "ai"] as const) {
      if (this.running.has(name)) continue;
      const next = [...this.jobs].reverse().find((job) => job.status === "queued" && lane(job.gitOperation) === name);
      if (!next) continue;
      this.running.set(name, next.id);
      void this.run(next).finally(() => { this.running.delete(name); this.pump(); });
    }
  }

  /** The steps of a job, decided when it starts (pull and switch restart localhost only when it is running). */
  private async steps(job: WebGitJob, runtime: Runtime): Promise<Step[]> {
    const request = job.request;
    const step = (id: string, label: string, run: Step["run"]): Step => ({ task: createJobTask(id, label), run });
    const afterUpdate = async (clearViteCache: boolean) => {
      if (!clearViteCache) return [];
      const steps = [step("cache", "Clear Vite cache", () => this.git.clearViteCache())];
      const state = await this.localhost.state();
      if (state.status === "online") steps.push(step("restart", "Restart localhost", async () => {
        await this.localhost.restart(state.target ?? "development", state.protocol);
      }));
      return steps;
    };
    if (request.operation === "fetch") return [step("fetch", "Check origin for new commits", () => this.git.fetchRemote())];
    if (request.operation === "pull") return [
      step("pull", "Pull from origin", () => this.git.pull()),
      ...await afterUpdate(request.clearViteCache),
    ];
    if (request.operation === "switch") return [
      step("switch", `Switch to ${request.branch}`, () => this.git.switchBranch(request.branch)),
      step("pull", "Pull latest commits", async () => { if (await this.git.hasUpstream()) await this.git.pull(); }),
      ...await afterUpdate(request.clearViteCache),
    ];
    if (request.operation === "commit") return [
      ...(request.files.length ? [step("commit", `Commit ${request.files.length} files`, () => this.git.commit(request.files, request.message))] : []),
      step("push", "Push to origin", () => this.git.push()),
    ];
    const prepared = await this.git.summaryState();
    const fileTasks = prepared.pending.map((file) => createJobTask(`file:${file}`, file));
    if (prepared.complete) return [step("summary", "Saved summary is up to date", async () => ["Nothing changed since the last summary."])];
    return [{
      task: createJobTask("summary", prepared.pending.length ? `AI summary of ${prepared.pending.length} files` : "AI commit message"),
      run: async () => {
        for (const task of fileTasks) startJobTask(task);
        const summary = await this.git.summarizer.generate(prepared, (cancel) => { runtime.cancel = cancel; });
        if (summary.provider) job.aiProviders = [summary.provider];
        for (const task of fileTasks) {
          const entry = summary.files.find((file) => `file:${file.path}` === task.id);
          finishJobTask(task, entry ? "completed" : "failed", entry ? [entry.what, `Why: ${entry.why}`] : ["The AI did not return a summary for this file."]);
        }
        return [`Commit message: ${summary.message}`];
      },
    }, ...fileTasks.map((task) => ({ task, run: async () => undefined }))];
  }

  private async run(job: WebGitJob) {
    const runtime: Runtime = { cancelled: false };
    this.runtimes.set(job.id, runtime);
    const now = () => new Date().toISOString();
    job.status = "running";
    job.startedAt = now();
    job.progressLabel = "Starting";
    this.log(job, "system", `${job.name} started.`);
    try {
      const steps = await this.steps(job, runtime);
      job.total = steps.length;
      job.report = { operation: "run", component: "web-git", startedAt: job.startedAt, items: [], steps: steps.map((item) => item.task) };
      await this.persist();
      for (const item of steps) {
        if (runtime.cancelled) throw new Error("Cancelled.");
        if (item.task.status !== "pending") { job.completed += 1; continue; }
        startJobTask(item.task);
        job.progressLabel = item.task.label;
        this.log(job, "stdout", item.task.label);
        await this.persist();
        try {
          const details = await item.run();
          if ((item.task.status as DeploymentJobReportStep["status"]) === "running") finishJobTask(item.task, "completed", details ?? []);
        } catch (cause) {
          finishJobTask(item.task, "failed", [cause instanceof Error ? cause.message : String(cause)]);
          throw cause;
        }
        job.completed += 1;
        await this.persist();
      }
      job.status = "completed";
      job.progressLabel = "Done";
      this.log(job, "system", `${job.name} completed.`);
    } catch (cause) {
      if (runtime.cancelled) {
        job.status = "cancelled";
        job.progressLabel = "Cancelled";
      } else {
        job.status = "failed";
        job.error = cause instanceof Error ? cause.message : String(cause);
        job.progressLabel = "Failed";
        this.log(job, "stderr", job.error);
      }
      job.retryable = true;
    } finally {
      if (job.report) finishPendingJobTasks(job.report.steps, job.status === "completed" ? "completed" : "skipped");
      job.finishedAt = now();
      if (job.report) job.report.finishedAt = job.finishedAt;
      job.cancellable = false;
      job.pausable = false;
      this.runtimes.delete(job.id);
      await this.persist();
    }
  }

  async cancel(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || !active(job)) return;
    const runtime = this.runtimes.get(id);
    if (runtime) {
      // A git step that already started finishes (stopping git midway would leave the repository half-changed).
      runtime.cancelled = true;
      runtime.cancel?.();
      return;
    }
    job.status = "cancelled";
    job.cancellable = false;
    job.retryable = true;
    job.progressLabel = "Cancelled";
    job.finishedAt = new Date().toISOString();
    await this.persist();
  }

  async pause() { /* Git jobs are short steps and cannot pause. */ }
  async resume() { /* Nothing to resume. */ }

  async retry(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (job && ["failed", "cancelled"].includes(job.status)) await this.start(job.request);
  }

  async delete(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || active(job)) return;
    this.jobs = this.jobs.filter((item) => item.id !== id);
    await this.persist();
  }

  async clearFinished() {
    await this.ensureLoaded();
    this.jobs = this.jobs.filter(active);
    await this.persist();
  }
}
