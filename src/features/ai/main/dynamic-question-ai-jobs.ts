import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  DynamicQuestionAiJob,
  DynamicQuestionAiJobInput,
  DynamicQuestionAiJobsSnapshot,
} from "../../../shared/domain/models.js";
import { LocalAiService, type LocalAiConfiguration } from "./local-ai.js";

type StoredState = { jobs: DynamicQuestionAiJob[] };

export class DynamicQuestionAiJobManager {
  private jobs: DynamicQuestionAiJob[] = [];
  private loadPromise: Promise<void> | null = null;
  private persistChain = Promise.resolve();
  private runtimes = new Map<string, LocalAiService>();

  constructor(
    private readonly userDataPath: string,
    private readonly configuration: LocalAiConfiguration,
  ) {}

  private get filePath() {
    return path.join(this.userDataPath, "dynamic-question-ai-jobs.json");
  }

  private ensureLoaded() {
    this.loadPromise ??= this.load();
    return this.loadPromise;
  }

  private async load() {
    try {
      const stored = JSON.parse(await fs.readFile(this.filePath, "utf8")) as StoredState;
      this.jobs = Array.isArray(stored.jobs) ? stored.jobs.slice(0, 50).map((job) =>
        ["queued", "running"].includes(job.status)
          ? { ...job, status: "queued" as const, startedAt: undefined, finishedAt: undefined }
          : job
      ) : [];
    } catch {
      this.jobs = [];
    }
    await this.persist();
    this.schedule();
  }

  private async persist() {
    const contents = JSON.stringify({ jobs: this.jobs.slice(0, 50) }, null, 2);
    this.persistChain = this.persistChain.then(async () => {
      await fs.mkdir(this.userDataPath, { recursive: true });
      await fs.writeFile(this.filePath, contents, "utf8");
    });
    await this.persistChain;
  }

  private snapshot(): DynamicQuestionAiJobsSnapshot {
    return { jobs: structuredClone(this.jobs) };
  }

  async list() {
    await this.ensureLoaded();
    return this.snapshot();
  }

  async get(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    return job ? structuredClone(job) : null;
  }

  async resolveDraft(id: string, resolution: "saved" | "discarded") {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== "completed" || job.draftStatus !== "pending")
      return job ? structuredClone(job) : null;
    job.draftStatus = resolution;
    await this.persist();
    return structuredClone(job);
  }

  async start(input: DynamicQuestionAiJobInput) {
    await this.ensureLoaded();
    const active = this.jobs.find((job) =>
      ["queued", "running", "paused"].includes(job.status)
      && job.input.route === input.route
    );
    if (active) return structuredClone(active);
    const job: DynamicQuestionAiJob = {
      id: randomUUID(),
      operation: input.operation,
      input: structuredClone(input),
      status: "queued",
      createdAt: new Date().toISOString(),
    };
    this.jobs.unshift(job);
    await this.persist();
    this.schedule();
    return structuredClone(job);
  }

  async cancel(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || !["queued", "running", "paused"].includes(job.status)) return this.snapshot();
    this.runtimes.get(id)?.cancelDynamicQuestionAi();
    job.status = "cancelled";
    job.finishedAt = new Date().toISOString();
    await this.persist();
    return this.snapshot();
  }

  async pause(_id: string) { return this.list(); }
  async resume(_id: string) { return this.list(); }

  async retry(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (job && ["failed", "cancelled"].includes(job.status)) await this.start(job.input);
    return this.snapshot();
  }

  async delete(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.find((item) => item.id === id);
    if (!job || ["queued", "running", "paused"].includes(job.status) || job.draftStatus === "pending") return this.snapshot();
    this.jobs = this.jobs.filter((item) => item.id !== id);
    await this.persist();
    return this.snapshot();
  }

  async clearFinished() {
    await this.ensureLoaded();
    this.jobs = this.jobs.filter((job) => ["queued", "running", "paused"].includes(job.status) || job.draftStatus === "pending");
    await this.persist();
    return this.snapshot();
  }

  private schedule() {
    if (this.runtimes.size >= 2) return;
    for (const job of this.jobs.filter((item) => item.status === "queued").slice(0, 2 - this.runtimes.size))
      void this.run(job);
  }

  private async run(job: DynamicQuestionAiJob) {
    const service = new LocalAiService(this.configuration);
    this.runtimes.set(job.id, service);
    job.status = "running";
    job.startedAt = new Date().toISOString();
    job.finishedAt = undefined;
    job.error = undefined;
    job.result = undefined;
    await this.persist();
    try {
      const input = job.input;
      job.result = input.operation === "fix"
        ? await service.fixDynamicQuestion({
            originalQuestion: input.question,
            currentCode: input.question.advancedDynamic!,
            currentSummary: input.currentSummary!,
            context: input.context,
            diagnostics: input.diagnostics,
            instructions: input.instructions,
            provider: "codex-cli",
          })
        : await service.createDynamicQuestionProposal({
            question: input.question,
            context: input.context,
            instructions: input.instructions || undefined,
            provider: "codex-cli",
          });
      if (job.status === "running") {
        job.status = "completed";
        for (const previous of this.jobs) {
          if (previous.id !== job.id && previous.input.route === job.input.route && previous.draftStatus === "pending")
            previous.draftStatus = "superseded";
        }
        job.draftStatus = "pending";
      }
    } catch (cause) {
      if ((job.status as string) !== "cancelled") {
        job.status = "failed";
        job.error = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      job.finishedAt ??= new Date().toISOString();
      this.runtimes.delete(job.id);
      await this.persist();
      this.schedule();
    }
  }
}
