import { promises as fs } from "node:fs";
import path from "node:path";
import type { IpcMain } from "electron";

type JobLike = { id?: unknown; kind?: unknown; status?: unknown; createdAt?: unknown };

const isJob = (value: unknown): value is { id: string; createdAt: string } => {
  const job = value as JobLike | null;
  return Boolean(job && typeof job.id === "string" && typeof job.kind === "string" && typeof job.status === "string" && typeof job.createdAt === "string");
};

/**
 * Remembers, for every background job, the page that started it, so each job page can link back to it.
 * The renderer reports its route on every navigation; every IPC handler is wrapped, and a job the handler
 * returns (or a job snapshot entry created during the call) gets the route that was open when it was called.
 * Job pages themselves are not a source: a retry started there keeps the original job's page.
 */
export class JobSourceRoutes {
  private routes: Record<string, string> | null = null;
  private current = "";
  private saving = Promise.resolve();

  constructor(private readonly file: string) {}

  setCurrent(route: string) { this.current = route; }

  install(ipcMain: IpcMain) {
    ipcMain.on("app:route", (_event, route: unknown) => { if (typeof route === "string") this.setCurrent(route); });
    ipcMain.handle("jobs:source-route", async (_event, id: unknown) => typeof id === "string" ? (await this.load())[id] ?? null : null);
    const handle = ipcMain.handle.bind(ipcMain);
    ipcMain.handle = (channel, listener) => handle(channel, async (event, ...args) => {
      const route = this.current;
      const startedAt = Date.now() - 1000;
      const result = await listener(event, ...args);
      if (channel !== "jobs:list" && channel !== "jobs:source-route") void this.claim(result, route, startedAt).catch(() => undefined);
      return result;
    });
  }

  private async load() {
    if (this.routes) return this.routes;
    this.routes = await fs.readFile(this.file, "utf8").then((text) => JSON.parse(text) as Record<string, string>, () => ({}));
    return this.routes;
  }

  private async claim(result: unknown, route: string, startedAt: number) {
    if (!route || /^\/(v2\/)?jobs(\/|$)/.test(route)) return;
    const candidates = isJob(result) ? [result]
      : Array.isArray((result as { jobs?: unknown } | null)?.jobs) ? ((result as { jobs: unknown[] }).jobs).filter(isJob) : [];
    const routes = await this.load();
    const fresh = candidates.filter((job) => !(job.id in routes) && Date.parse(job.createdAt) >= startedAt);
    if (!fresh.length) return;
    for (const job of fresh) routes[job.id] = route;
    // Keep the newest 1000.
    const entries = Object.entries(routes);
    if (entries.length > 1000) this.routes = Object.fromEntries(entries.slice(-1000));
    this.saving = this.saving.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(this.file, JSON.stringify(this.routes), "utf8");
    });
    await this.saving;
  }
}
