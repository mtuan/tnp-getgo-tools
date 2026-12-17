import { promises as fs } from "node:fs";
import path from "node:path";
import type { IpcMain } from "electron";
import { findRelatedRepository } from "../../../shared/main/repository-locator.js";
import { newerRemoteBranches, parsePorcelainStatus, parseWebGitJobRequest, validCommitFiles, type WebGitStatus } from "../domain/web-git.js";
import type { WebGitJobManager } from "./web-git-jobs.js";
import { getGoWebRuntimeConfig } from "./local-web-runtime.js";
import type { AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { gitIn } from "./git-tracked-state.js";
import { WebGitSummarizer } from "./web-git-summary.js";

const branchFormat = "%(refname:short)%00%(committerdate:iso-strict)%00%(authorname)%00%(subject)";

function errorText(cause: unknown) {
  const error = cause as { stderr?: string; message?: string };
  const text = (error.stderr || error.message || String(cause)).trim();
  return text.split("\n").filter((line) => !/^hint:/.test(line)).slice(0, 4).join("\n");
}

/** Reads and changes the GetGo Web checkout's git state, one step at a time. Jobs run the long steps. */
export class WebGitService {
  private queue: Promise<unknown> = Promise.resolve();
  private fetchedAt: string | null = null;
  private fetchError: string | null = null;
  readonly summarizer: WebGitSummarizer;

  constructor(private readonly toolsAppPath: string, aiPreference: () => Promise<AiCliProviderPreference> = async () => "auto", summaryStoreFile?: string) {
    this.summarizer = new WebGitSummarizer(aiPreference, summaryStoreFile);
  }

  async repository() {
    const root = await findRelatedRepository(this.toolsAppPath, {
      packageName: getGoWebRuntimeConfig.repositoryName,
      directoryName: getGoWebRuntimeConfig.repositoryDirectory,
      environmentVariable: getGoWebRuntimeConfig.repositoryEnvironmentVariable,
    });
    if (!root) throw new Error(`GetGo Web repository was not found. Set ${getGoWebRuntimeConfig.repositoryEnvironmentVariable} to its absolute path.`);
    return root;
  }

  /** Runs one git step after the previous one, reporting git's own error text. */
  private step<T>(operation: (git: ReturnType<typeof gitIn>, repositoryPath: string) => Promise<T>): Promise<T> {
    const run = async () => {
      const repositoryPath = await this.repository();
      try { return await operation(gitIn(repositoryPath), repositoryPath); }
      catch (cause) { throw new Error(errorText(cause)); }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Local state only; fast. */
  status() {
    return this.step((_git, repositoryPath) => this.read(repositoryPath));
  }

  fetchRemote() {
    return this.step(async (git) => {
      try {
        await git(["fetch", "--prune", "--quiet", "origin"], 60_000);
        this.fetchedAt = new Date().toISOString();
        this.fetchError = null;
      } catch (cause) {
        this.fetchError = errorText(cause);
        throw cause;
      }
    });
  }

  /** Rebases local commits on the upstream; uncommitted changes are stashed and restored around it. */
  pull() {
    return this.step((git) => this.pullIn(git));
  }

  private async pullIn(git: ReturnType<typeof gitIn>) {
    try {
      await git(["pull", "--rebase", "--autostash"], 180_000);
    } catch (cause) {
      await git(["rebase", "--abort"]).catch(() => undefined);
      throw cause;
    }
  }

  /** Switches to a remote branch, creating its tracking branch when needed. */
  switchBranch(branch: string) {
    return this.step(async (git) => {
      if (branch.startsWith("-")) throw new Error(`Invalid branch name: ${branch}`);
      await git(["check-ref-format", "--branch", branch]);
      await git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`]).catch(() => { throw new Error(`origin/${branch} does not exist.`); });
      await git(["switch", branch], 60_000);
    });
  }

  async hasUpstream() {
    return (await this.status()).upstream !== null;
  }

  clearViteCache() {
    return this.step((_git, repositoryPath) => fs.rm(path.join(repositoryPath, "node_modules", ".vite"), { recursive: true, force: true }));
  }

  /** Commits exactly the given changed files, whatever else is staged. */
  commit(files: string[], message: string) {
    return this.step(async (git, repositoryPath) => {
      if (!message.trim()) throw new Error("Enter a commit message.");
      const changes = (await this.read(repositoryPath)).changes;
      const chosen = validCommitFiles(files, changes);
      // Tracked files can sit under an ignored folder (build/), which `git add <path>` refuses; -u stages them anyway.
      const untracked = new Set(changes.filter((change) => change.code === "??").map((change) => change.path));
      const tracked = chosen.filter((file) => !untracked.has(file));
      const added = chosen.filter((file) => untracked.has(file));
      if (tracked.length) await git(["add", "-u", "--", ...tracked]);
      if (added.length) await git(["add", "--", ...added]);
      await git(["commit", "--only", "-m", message.trim(), "--", ...chosen], 120_000);
    });
  }

  /** Pushes the branch; when the remote moved on, replays the local commits on top of it and pushes again. */
  push() {
    return this.step(async (git) => {
      const branch = (await git(["symbolic-ref", "--short", "HEAD"])).stdout.trim();
      const upstream = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).then(({ stdout }) => stdout.trim(), () => "");
      if (!upstream) { await git(["push", "-u", "origin", branch], 120_000); return; }
      try { await git(["push"], 120_000); }
      catch {
        await this.pullIn(git);
        await git(["push"], 120_000);
      }
    });
  }

  /** Saved AI summaries for the current changes, and which files still need one. Fast: no AI. */
  async summaryState() {
    const repositoryPath = await this.repository();
    const { changes } = await this.status();
    return this.summarizer.prepare(gitIn(repositoryPath), repositoryPath, changes);
  }

  private async read(repositoryPath: string): Promise<WebGitStatus> {
    const git = gitIn(repositoryPath);
    const optional = (args: string[]) => git(args).then(({ stdout }) => stdout.trim(), () => "");
    const branch = await optional(["symbolic-ref", "--quiet", "--short", "HEAD"]) || null;
    const upstream = await optional(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]) || null;
    const [counts, headLine, porcelain, upstreamDate, refs] = await Promise.all([
      upstream ? optional(["rev-list", "--left-right", "--count", "HEAD...@{u}"]) : Promise.resolve(""),
      optional(["log", "-1", "--format=%h%x00%cI%x00%s"]),
      git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]).then(({ stdout }) => stdout),
      upstream ? optional(["log", "-1", "--format=%cI", "@{u}"]) : Promise.resolve(""),
      optional(["for-each-ref", `--format=${branchFormat}`, "refs/remotes/origin"]),
    ]);
    const [ahead = 0, behind = 0] = counts.split(/\s+/).map(Number);
    const [hash, committedAt, subject] = headLine.split("\0");
    // A branch is "newer" when its last commit is later than this branch's newest known commit.
    const newest = [committedAt, upstreamDate].filter(Boolean).sort().at(-1) ?? null;
    return {
      repositoryPath,
      branch,
      upstream,
      ahead: ahead || 0,
      behind: behind || 0,
      head: hash ? { hash, subject: subject ?? "", committedAt } : null,
      changes: parsePorcelainStatus(porcelain),
      newerBranches: newerRemoteBranches(refs, "origin", branch, newest),
      fetchedAt: this.fetchedAt,
      fetchError: this.fetchError,
    };
  }
}

export function registerWebGitIpc(ipcMain: IpcMain, service: WebGitService, jobs: WebGitJobManager) {
  ipcMain.handle("web-git:status", () => service.status());
  ipcMain.handle("web-git:summary", async () => {
    const { summary, pending, complete } = await service.summaryState();
    return { summary, pending, complete };
  });
  ipcMain.handle("web-git:start-job", async (_event, request: unknown) => {
    const job = await jobs.start(parseWebGitJobRequest(request));
    return { id: job.id };
  });
}
