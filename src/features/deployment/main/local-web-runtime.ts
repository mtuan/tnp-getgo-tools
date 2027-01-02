import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import path from "node:path";
import { promisify } from "node:util";
import type { BackgroundJob, DeploymentProduct, LocalWebProtocol, LocalWebRuntimeSnapshot, WebDeploymentTarget } from "../../../shared/domain/models.js";
import { findRelatedRepository } from "../../../shared/main/repository-locator.js";
import { spawnIndependent } from "../../../shared/main/spawn-independent.js";
import { resolveLocalNetworkUrl } from "./local-network-address.js";
import { stopWindowsProcessTree } from "./stop-windows-process-tree.js";

export interface LocalWebRuntimeConfig {
  id: "web" | "web-production" | "app" | "design";
  product: DeploymentProduct;
  displayName: string;
  repositoryName: string;
  repositoryDirectory: string;
  repositoryEnvironmentVariable: string;
  url: string;
  healthPath?: string;
  command(target: WebDeploymentTarget): string[];
  executable?: string;
  warmCommand?: string[];
  startupTimeoutMs?: number;
  requiresFirebaseConfig?: boolean;
  exposeToNetwork?: boolean;
  /** Always this Firebase environment, whatever the caller asks for. */
  target?: WebDeploymentTarget;
  env?: Record<string, string>;
}

export const getGoWebRuntimeConfig: LocalWebRuntimeConfig = {
  id: "web",
  product: "web",
  displayName: "GetGo Web",
  repositoryName: "tnp-getgo-web",
  repositoryDirectory: "tnp-getgo-web",
  repositoryEnvironmentVariable: "GETGO_WEB_ROOT",
  url: "https://localhost:5173",
  healthPath: "/manifest.json",
  command: target => ["run", target === "development" ? "dev:getgo:dev" : `dev:getgo:${target}`, "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"],
  warmCommand: ["run", "warm:dev", "--", "--url", "https://localhost:5173"],
  // prepare:shared can check, build, pack, and install getgo-logics before
  // Vite binds its port. A cold Windows checkout regularly exceeds one minute.
  startupTimeoutMs: 10 * 60_000,
  exposeToNetwork: true,
};

/**
 * The same Web checkout connected to the Prod Firebase, beside the Dev server. The port is its own browser origin, so
 * sign-ins and saved data never mix. Keep the port in step with devPreviewPorts in tnp-getgo-web.
 */
export const getGoWebProductionRuntimeConfig: LocalWebRuntimeConfig = {
  ...getGoWebRuntimeConfig,
  id: "web-production",
  displayName: "GetGo Web (Prod Firebase)",
  url: "https://localhost:5175",
  command: () => ["run", "dev:getgo:production", "--", "--host", "0.0.0.0", "--port", "5175", "--strictPort"],
  warmCommand: ["run", "warm:dev", "--", "--url", "https://localhost:5175"],
  target: "production",
  // The Dev server installs changed packages; two installs at once in one folder would break each other.
  env: { GETGO_DEPS_SYNC: "follow" },
};

export const getGoAppRuntimeConfig: LocalWebRuntimeConfig = {
  id: "app",
  product: "app",
  displayName: "GetGo App",
  repositoryName: "tnp-getgo",
  repositoryDirectory: "tnp-getgo-app",
  repositoryEnvironmentVariable: "GETGO_APP_ROOT",
  url: "http://localhost:8081",
  command: () => ["run", "web", "--", "--port", "8081"],
};

export const getGoDesignRuntimeConfig: LocalWebRuntimeConfig = {
  id: "design",
  product: "web",
  displayName: "GetGo Design Server",
  repositoryName: "@tnp/getgo-tools",
  repositoryDirectory: "tnp-getgo-tools",
  repositoryEnvironmentVariable: "GETGO_TOOLS_ROOT",
  url: "http://127.0.0.1:8766",
  command: () => ["-m", "http.server", "8766", "--bind", "127.0.0.1", "--directory", "design/kids-friendly"],
  executable: process.platform === "win32" ? "python" : "python3",
  requiresFirebaseConfig: false,
};

const servesWeb = (config: LocalWebRuntimeConfig) => config.id === "web" || config.id === "web-production";
const execFileAsync = promisify(execFile);
const npmExecutable = process.platform === "win32" ? "npm.cmd" : "npm";
interface PersistedRuntime {
  pid: number;
  startedAt: string;
  protocol?: LocalWebProtocol;
}

function runtimeFailureSummary(job: BackgroundJob, fallback: string) {
  const useful = (job.logs ?? [])
    .map(log => log.message.trim())
    .filter(message => /required permissions|incorrect user|entity not authorized|missing required environment|failed to resolve plugin|graphql request failed/i.test(message))
    .filter((message, index, values) => values.indexOf(message) === index);
  const authorization = useful.find(message => /entity not authorized/i.test(message));
  const permission = useful.find(message => /required permissions/i.test(message));
  const configuration = useful.find(message => /missing required environment|failed to resolve plugin/i.test(message));
  return [permission, authorization, configuration].filter(Boolean).join("\n") || useful.at(-1) || fallback;
}

export class LocalWebRuntimeManager {
  /** The server started by this Tools run; a server from an earlier run is found through the saved pid. */
  private watchedPid: number | null = null;
  private startedAt: string | null = null;
  private error: string | null = null;
  private readonly stateFile: string;
  private readonly jobFile: string;
  private readonly stdoutFile: string;
  private readonly stderrFile: string;
  private lastJob: BackgroundJob | null = null;
  private lastJobLoaded: Promise<void> | null = null;
  private jobPersistChain: Promise<void> = Promise.resolve();
  private lastConfirmedOnlineAt = 0;
  private operation: Promise<LocalWebRuntimeSnapshot> | null = null;
  private protocol: LocalWebProtocol;

  constructor(
    private readonly toolsAppPath: string,
    userDataPath: string,
    private readonly config: LocalWebRuntimeConfig = getGoWebRuntimeConfig,
  ) {
    const prefix = `local-${config.id}-runtime`;
    this.stateFile = path.join(userDataPath, `${prefix}.json`);
    this.jobFile = path.join(userDataPath, `${prefix}-job.json`);
    this.stdoutFile = path.join(userDataPath, `${prefix}.stdout.log`);
    this.stderrFile = path.join(userDataPath, `${prefix}.stderr.log`);
    this.protocol = new URL(config.url).protocol === "https:" ? "https" : "http";
  }

  private runtimeUrl(protocol = this.protocol) {
    const value = new URL(this.config.url);
    value.protocol = `${protocol}:`;
    return value.origin;
  }

  setPreferredProtocol(protocol: LocalWebProtocol) {
    if (servesWeb(this.config)) this.protocol = protocol;
  }

  private async loadLastJob() {
    try {
      this.lastJob = JSON.parse(await fs.readFile(this.jobFile, "utf8")) as BackgroundJob;
    } catch {
      this.lastJob = null;
    }
  }

  private async ensureLastJobLoaded() {
    await (this.lastJobLoaded ??= this.loadLastJob());
  }

  private async persistLastJob() {
    if (!this.lastJob) return;
    const contents = `${JSON.stringify(this.lastJob, null, 2)}\n`;
    this.jobPersistChain = this.jobPersistChain.then(async () => {
      await fs.mkdir(path.dirname(this.jobFile), { recursive: true });
      await fs.writeFile(this.jobFile, contents, "utf8");
    });
    await this.jobPersistChain;
  }

  private async syncOutputLogs() {
    if (!this.lastJob) return;
    const systemLogs = (this.lastJob.logs ?? []).filter(entry => entry.stream === "system");
    const read = async (file: string, stream: "stdout" | "stderr") => {
      try {
        const value = await fs.readFile(file, "utf8");
        return value.replace(/\u001b\[[0-9;]*m/g, "").replace(/\r/g, "").split("\n")
          .map(message => message.trimEnd()).filter(Boolean)
          .map(message => ({ timestamp: this.startedAt ?? this.lastJob!.startedAt ?? new Date().toISOString(), stream, message }));
      } catch {
        return [];
      }
    };
    const [stdout, stderr] = await Promise.all([
      read(this.stdoutFile, "stdout"),
      read(this.stderrFile, "stderr"),
    ]);
    this.lastJob.logs = [...systemLogs, ...stdout, ...stderr].slice(-1000);
    const latest = [...stdout, ...stderr].at(-1);
    if (latest && !this.lastJob.progressLabel?.startsWith("Localhost ready"))
      this.lastJob.progressLabel = latest.message.slice(-500);
  }

  private async persistedRuntime(): Promise<PersistedRuntime | null> {
    try {
      const value = JSON.parse(await fs.readFile(this.stateFile, "utf8")) as PersistedRuntime;
      if (!Number.isInteger(value.pid) || value.pid <= 0 || typeof value.startedAt !== "string")
        return null;
      process.kill(value.pid, 0);
      return value;
    } catch {
      await fs.rm(this.stateFile, { force: true }).catch(() => undefined);
      return null;
    }
  }

  private async persist(runtime: PersistedRuntime | null) {
    if (!runtime) {
      await fs.rm(this.stateFile, { force: true });
      return;
    }
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    await fs.writeFile(this.stateFile, `${JSON.stringify(runtime, null, 2)}\n`, "utf8");
  }

  private async repositoryRoot() {
    const root = await findRelatedRepository(this.toolsAppPath, {
      packageName: this.config.repositoryName,
      directoryName: this.config.repositoryDirectory,
      environmentVariable: this.config.repositoryEnvironmentVariable,
    });
    if (root) return root;
    throw new Error(`GetGo ${this.config.product === "web" ? "Web" : "App"} repository was not found. Set ${this.config.repositoryEnvironmentVariable} to its absolute path.`);
  }

  private async isOnline() {
    // Expo can need several minutes for its first web bundle. Treat its bound
    // Metro port as ready so health probes do not repeatedly abort cold SSR.
    if (this.config.product === "app") return Boolean(await this.listenerPid());
    try {
      const runtimeUrl = new URL(`${this.runtimeUrl()}${this.config.healthPath ?? ""}`);
      // Vite is launched on 0.0.0.0 and may expose only an IPv4 listener on
      // macOS. Node can resolve localhost to ::1 first without falling back,
      // leaving Tools in "Starting" even though browsers can open the server.
      // Keep localhost as the public URL, but probe its explicit loopback peer.
      if (runtimeUrl.hostname === "localhost") runtimeUrl.hostname = "127.0.0.1";
      if (["localhost", "127.0.0.1", "::1"].includes(runtimeUrl.hostname)) {
        return await new Promise<boolean>(resolve => {
          const handleResponse = (response: import("node:http").IncomingMessage) => {
            response.resume();
            const online = Boolean(response.statusCode && response.statusCode >= 200 && response.statusCode < 300);
            if (online) this.lastConfirmedOnlineAt = Date.now();
            resolve(online);
          };
          const request = runtimeUrl.protocol === "https:"
            ? httpsRequest(runtimeUrl, { rejectUnauthorized: false }, handleResponse)
            : httpRequest(runtimeUrl, handleResponse);
          request.setTimeout(1500, () => request.destroy());
          request.once("error", () => resolve(false));
          request.end();
        });
      }
      const response = await fetch(`${this.config.url}${this.config.healthPath ?? ""}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) this.lastConfirmedOnlineAt = Date.now();
      return response.ok;
    } catch {
      return false;
    }
  }

  private async listenerPid(): Promise<number | null> {
    try {
      const port = new URL(this.config.url).port;
      if (process.platform === "win32") {
        const { stdout } = await execFileAsync("netstat", ["-ano", "-p", "tcp"]);
        const match = stdout.split(/\r?\n/).find(line =>
          new RegExp(`(?:\\]|\\d):${port}\\s+.*\\sLISTENING\\s+\\d+\\s*$`, "i").test(line),
        );
        const pid = Number(match?.trim().split(/\s+/).at(-1));
        return Number.isInteger(pid) && pid > 0 ? pid : null;
      }
      const { stdout } = await execFileAsync("lsof", ["-nP", `-tiTCP:${port}`, "-sTCP:LISTEN"]);
      const pid = Number(stdout.trim().split(/\s+/)[0]);
      return Number.isInteger(pid) && pid > 0 ? pid : null;
    } catch {
      return null;
    }
  }

  private async processGroupId(pid: number): Promise<number | null> {
    if (process.platform === "win32") return null;
    try {
      const { stdout } = await execFileAsync("ps", ["-o", "pgid=", "-p", String(pid)]);
      const pgid = Number(stdout.trim());
      return Number.isInteger(pgid) && pgid > 0 ? pgid : null;
    } catch {
      return null;
    }
  }

  private async signalRuntime(pid: number, signal: NodeJS.Signals) {
    if (process.platform === "win32") {
      await stopWindowsProcessTree(pid, signal === "SIGKILL");
      return;
    }
    const [targetGroup, toolsGroup] = await Promise.all([
      this.processGroupId(pid),
      this.processGroupId(process.pid),
    ]);
    // npm -> shell -> Vite runs in one process group. Killing only Vite leaves
    // its supervisors alive and can keep or recreate the listener during a
    // restart. Never group-signal when it would include GetGo Tools itself.
    if (targetGroup && targetGroup !== toolsGroup) process.kill(-targetGroup, signal);
    else process.kill(pid, signal);
  }

  private async waitUntilPortFree(timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!await this.listenerPid()) return true;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return !await this.listenerPid();
  }

  private async clearExistingRuntime() {
    const persisted = await this.persistedRuntime();
    if (persisted?.protocol) this.protocol = persisted.protocol;
    const managedPid = this.watchedPid ?? persisted?.pid;
    const listenerPid = await this.listenerPid();
    const pid = listenerPid ?? managedPid;
    if (!pid) {
      this.watchedPid = null;
      await this.persist(null);
      return;
    }

    await this.signalRuntime(pid, "SIGTERM");
    this.watchedPid = null;
    await this.persist(null);
    if (await this.waitUntilPortFree(4_000)) return;

    const remainingPid = await this.listenerPid();
    if (remainingPid) await this.signalRuntime(remainingPid, "SIGKILL");
    if (!await this.waitUntilPortFree(2_000))
      throw new Error(`${this.config.url} remained occupied after stopping its existing process.`);
  }

  private async waitUntilOnline(timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.isOnline()) return true;
      if (this.watchedPid === null && this.error) return false;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return await this.isOnline();
  }

  private singleFlight(operation: () => Promise<LocalWebRuntimeSnapshot>) {
    if (this.operation) return this.operation;
    const request = operation();
    this.operation = request;
    void request.finally(() => {
      if (this.operation === request) this.operation = null;
    }).catch(() => undefined);
    return request;
  }

  async state(): Promise<LocalWebRuntimeSnapshot> {
    await this.ensureLastJobLoaded();
    await this.syncOutputLogs();
    if (this.lastJob?.status === "failed") {
      const summary = runtimeFailureSummary(this.lastJob, this.lastJob.error ?? "Local runtime failed.");
      this.lastJob.error = summary;
      this.error = summary;
    }
    const persisted = await this.persistedRuntime();
    if (persisted?.protocol) this.protocol = persisted.protocol;
    const online = await this.isOnline();
    const managed = Boolean(this.watchedPid || persisted);
    const pid = this.watchedPid ?? persisted?.pid;
    const startedAt = this.startedAt ?? persisted?.startedAt;
    const recentlyOnline = this.lastConfirmedOnlineAt > 0 && Date.now() - this.lastConfirmedOnlineAt < 6_000;
    return {
      status: online || (managed && recentlyOnline) ? "online" : managed ? "starting" : this.error ? "error" : "offline",
      url: this.runtimeUrl(),
      networkUrl: this.config.exposeToNetwork ? resolveLocalNetworkUrl(this.runtimeUrl()) : undefined,
      managed,
      target: this.config.target ?? this.lastJob?.target ?? "development",
      pid,
      startedAt,
      error: this.error ?? undefined,
      lastJob: this.lastJob ? structuredClone(this.lastJob) : undefined,
      protocol: this.protocol,
    };
  }

  start(operation: "start" | "restart" = "start", target: WebDeploymentTarget = "development", protocol?: LocalWebProtocol) {
    return this.singleFlight(() => this.startInternal(operation, target, protocol));
  }

  private async startInternal(operation: "start" | "restart", requestedTarget: WebDeploymentTarget, protocol?: LocalWebProtocol) {
    const target = this.config.target ?? requestedTarget;
    await this.ensureLastJobLoaded();
    this.lastConfirmedOnlineAt = 0;
    await this.clearExistingRuntime();
    if (protocol && servesWeb(this.config)) this.protocol = protocol;
    const runtimeUrl = this.runtimeUrl();
    const repositoryRoot = await this.repositoryRoot();
    const operationStartedAt = new Date().toISOString();
    this.startedAt = operationStartedAt;
    this.error = null;
    const firebasePrefix = `GETGO_FIREBASE_${target.toUpperCase()}`;
    const projectId = process.env[`${firebasePrefix}_PROJECT_ID`]?.trim();
    const projectNumber = process.env[`${firebasePrefix}_PROJECT_NUMBER`]?.trim();
    const apiKey = process.env[`${firebasePrefix}_API_KEY`]?.trim();
    if ((this.config.requiresFirebaseConfig ?? this.config.product === "web") && (!projectId || !projectNumber || !apiKey))
      throw new Error(`${target} Firebase configuration is incomplete in GetGo Tools .env.`);
    const command = this.config.command(target);
    const job: BackgroundJob = {
      id: randomUUID(),
      kind: "deploy",
      deploymentProduct: this.config.product,
      component: "web",
      operation: "run",
      target,
      name: `${operation === "restart" ? "Restart" : "Start"} ${this.config.displayName}`,
      description: `Run ${this.config.displayName} on ${runtimeUrl}`,
      status: "running",
      completed: 1,
      total: 1,
      progressLabel: "Starting localhost",
      createdAt: operationStartedAt,
      startedAt: operationStartedAt,
      cancellable: false,
      retryable: false,
      logs: [{ timestamp: operationStartedAt, stream: "system", message: `$ ${this.config.executable ?? npmExecutable} ${command.join(" ")}` }],
    };
    this.lastJob = job;
    await this.persistLastJob();
    await Promise.all([
      fs.writeFile(this.stdoutFile, "", "utf8"),
      fs.writeFile(this.stderrFile, "", "utf8"),
    ]);
    let pid: number;
    try {
      // Not a child of Tools: quitting or restarting Tools (or the dev launcher killing its process tree)
      // leaves localhost running, and the next Tools run re-attaches through the saved pid and port.
      pid = await spawnIndependent({
        executable: this.config.executable ?? npmExecutable,
        args: command,
        cwd: repositoryRoot,
        env: {
          ...process.env,
          ...(servesWeb(this.config) ? { GETGO_LOCAL_PROTOCOL: this.protocol } : {}),
          ...this.config.env,
          ...((this.config.requiresFirebaseConfig ?? this.config.product === "web") ? {
            VITE_FIREBASE_API_KEY: apiKey!,
            VITE_FIREBASE_PROJECT_ID: projectId!,
            VITE_FIREBASE_MESSAGING_SENDER_ID: projectNumber!,
          } : {}),
        },
        stdoutFile: this.stdoutFile,
        stderrFile: this.stderrFile,
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      const finishedAt = new Date().toISOString();
      this.error = message;
      job.status = "failed";
      job.error = message;
      job.progressLabel = "Failed";
      job.finishedAt = finishedAt;
      job.logs?.push({ timestamp: finishedAt, stream: "stderr", message });
      await this.persistLastJob();
      throw cause;
    }
    await this.persist({ pid, startedAt: this.startedAt!, protocol: this.protocol });
    this.watchExit(pid, job);
    const startupTimeoutMs = this.config.startupTimeoutMs ?? 60_000;
    if (!await this.waitUntilOnline(startupTimeoutMs)) {
      const timeoutSeconds = Math.round(startupTimeoutMs / 1000);
      const message = this.error ?? `${this.config.displayName} did not become available within ${timeoutSeconds} seconds.`;
      await this.terminate().catch(() => undefined);
      throw new Error(message);
    }
    if (this.config.warmCommand) {
      job.progressLabel = "Warming common GetGo routes";
      job.logs?.push({
        timestamp: new Date().toISOString(),
        stream: "system",
        message: "The local server is ready. Precompiling common GetGo routes in the background.",
      });
      await this.persistLastJob();
      void this.warmRuntime(job, repositoryRoot, runtimeUrl, operationStartedAt);
    } else {
      job.progressLabel = "Localhost ready";
      job.durationMs = Math.max(0, Date.now() - Date.parse(operationStartedAt));
      await this.persistLastJob();
    }
    return this.state();
  }

  private async warmRuntime(job: BackgroundJob, repositoryRoot: string, runtimeUrl: string, operationStartedAt: string) {
    try {
      const { stdout, stderr } = await execFileAsync(
        "npm",
        this.config.warmCommand!.map(value => value === this.config.url ? runtimeUrl : value),
        { cwd: repositoryRoot, timeout: 180_000, maxBuffer: 10 * 1024 * 1024 },
      );
      if (this.lastJob?.id !== job.id) return;
      const completedAt = new Date().toISOString();
      for (const message of `${stdout}\n${stderr}`.replace(/\r/g, "").split("\n").filter(Boolean))
        job.logs?.push({ timestamp: completedAt, stream: "system", message });
      job.progressLabel = "Localhost ready";
      job.durationMs = Math.max(0, Date.parse(completedAt) - Date.parse(operationStartedAt));
    } catch (cause) {
      if (this.lastJob?.id !== job.id) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      const completedAt = new Date().toISOString();
      job.logs?.push({ timestamp: completedAt, stream: "system", message: `Background warmup did not finish: ${message}` });
      job.progressLabel = "Localhost ready (warmup incomplete)";
      job.durationMs = Math.max(0, Date.parse(completedAt) - Date.parse(operationStartedAt));
    }
    await this.persistLastJob();
  }

  /** The server is not our child, so its exit is noticed by polling its pid. */
  private watchExit(pid: number, job: BackgroundJob) {
    const timer = setInterval(() => {
      try { process.kill(pid, 0); return; } catch { /* exited */ }
      clearInterval(timer);
      if (this.watchedPid !== pid) return;
      this.watchedPid = null;
      void this.persist(null);
      if (this.lastJob?.id !== job.id || job.finishedAt) return;
      job.status = "failed";
      job.completed = job.total;
      job.finishedAt = new Date().toISOString();
      job.error = this.error = `${this.config.displayName} stopped.`;
      job.logs?.push({ timestamp: job.finishedAt, stream: "system", message: job.error });
      void this.persistLastJob();
    }, 1_000);
    timer.unref();
    this.watchedPid = pid;
  }

  private async terminate() {
    const persisted = await this.persistedRuntime();
    const pid = this.watchedPid ?? persisted?.pid;
    if (!pid) return;
    await this.signalRuntime(pid, "SIGTERM");
    this.watchedPid = null;
    await this.persist(null);
  }

  restart(target: WebDeploymentTarget = "development", protocol?: LocalWebProtocol) {
    return this.singleFlight(() => this.restartInternal(target, protocol));
  }

  private async restartInternal(target: WebDeploymentTarget, protocol?: LocalWebProtocol) {
    // An intentional restart must not inherit the health-check grace period
    // from the process that is being replaced.
    this.lastConfirmedOnlineAt = 0;
    await this.clearExistingRuntime();
    return this.startInternal("restart", target, protocol);
  }

  stop() {
    return this.singleFlight(() => this.stopInternal());
  }

  private async stopInternal() {
    await this.ensureLastJobLoaded();
    await this.clearExistingRuntime();
    this.lastConfirmedOnlineAt = 0;
    this.error = null;
    if (this.lastJob && this.lastJob.status === "running") {
      const finishedAt = new Date().toISOString();
      this.lastJob.status = "completed";
      this.lastJob.completed = this.lastJob.total;
      this.lastJob.progressLabel = "Localhost stopped";
      this.lastJob.finishedAt = finishedAt;
      this.lastJob.durationMs = this.lastJob.startedAt
        ? Math.max(0, Date.parse(finishedAt) - Date.parse(this.lastJob.startedAt))
        : undefined;
      this.lastJob.logs?.push({
        timestamp: finishedAt,
        stream: "system",
        message: `${this.config.displayName} localhost stopped by the user.`,
      });
      await this.persistLastJob();
    }
    return this.state();
  }

}
