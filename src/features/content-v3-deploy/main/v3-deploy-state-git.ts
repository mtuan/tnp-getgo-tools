import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ContentV3DeployTarget } from "../domain/content-v3-deploy.js";
import { mergeStateFiles, stateFileName, type DeployStateEntry, type DeployStateFile } from "../domain/deploy-state-file.js";

const run = promisify(execFile);

/** The deploy folder of each target under configs/deploys (the same names the backend deploy uses). */
const targetDirectory: Record<ContentV3DeployTarget, string> = { development: "getgo-dev", production: "getgo" };

/**
 * Content V3 deploy state tracked in the Tools repository, so every computer sees what any computer deployed:
 * configs/deploys/<target>/deploy-state/content-v3/<top-level folder>.json, one entry per folder or quiz path.
 * Reading merges this computer's files with the remote branch's (fetched, never checked out), newest entry winning.
 * After a deploy, Tools commits only these files and pushes them.
 */
export class GitDeployState {
  constructor(private readonly repository: string) {}

  private relativeDirectory(target: ContentV3DeployTarget) {
    return path.posix.join("configs", "deploys", targetDirectory[target], "deploy-state", "content-v3");
  }

  private git(args: string[], timeout = 30_000) {
    return run("git", args, { cwd: this.repository, timeout, maxBuffer: 32 * 1024 * 1024 });
  }

  private async upstream(): Promise<string | null> {
    return this.git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).then(({ stdout }) => stdout.trim() || null, () => null);
  }

  /** Fetches the remote branch so the other computer's deploys show. Offline or slow networks fall back to local files. */
  async fetch(): Promise<void> {
    const upstream = await this.upstream();
    if (!upstream) return;
    const [remote, ...branch] = upstream.split("/");
    await this.git(["fetch", "--quiet", remote, branch.join("/")], 20_000).catch(() => undefined);
  }

  async read(target: ContentV3DeployTarget): Promise<Map<string, DeployStateEntry>> {
    const directory = this.relativeDirectory(target);
    const local = await this.readLocal(directory);
    const upstream = await this.upstream();
    const remote = upstream ? await this.readRef(upstream, directory) : [];
    const merged = new Map<string, DeployStateEntry>();
    for (const file of [...local, ...remote]) for (const [key, entry] of Object.entries(mergeStateFiles([file]))) {
      const current = merged.get(key);
      if (!current || current.deployedAt < entry.deployedAt) merged.set(key, entry);
    }
    return merged;
  }

  private async readLocal(directory: string): Promise<DeployStateFile[]> {
    const absolute = path.join(this.repository, directory);
    const names = (await fs.readdir(absolute).catch(() => [] as string[])).filter((name) => name.endsWith(".json"));
    return Promise.all(names.map(async (name) => JSON.parse(await fs.readFile(path.join(absolute, name), "utf8")) as DeployStateFile));
  }

  private async readRef(ref: string, directory: string): Promise<DeployStateFile[]> {
    const listing = await this.git(["ls-tree", "--name-only", `${ref}:${directory}`]).then(({ stdout }) => stdout.split("\n").filter((name) => name.endsWith(".json")), () => []);
    return Promise.all(listing.map(async (name) => JSON.parse((await this.git(["show", `${ref}:${directory}/${name}`])).stdout) as DeployStateFile));
  }

  /**
   * Writes the given entries (null removes one) into the per-folder files, merged with what is already known,
   * then commits only those files and pushes. Returns a note when the push could not finish, for the job page.
   */
  async record(target: ContentV3DeployTarget, changes: Map<string, DeployStateEntry | null>, message: string): Promise<string | null> {
    if (!changes.size) return null;
    const directory = this.relativeDirectory(target);
    const known = await this.read(target);
    for (const [key, entry] of changes) {
      if (entry) known.set(key, entry);
      else known.delete(key);
    }
    const touched = new Set([...changes.keys()].map(stateFileName));
    const files = new Map<string, DeployStateFile>();
    for (const [key, entry] of known) {
      const name = stateFileName(key);
      if (!touched.has(name)) continue;
      files.set(name, { ...files.get(name), [key]: entry });
    }
    await fs.mkdir(path.join(this.repository, directory), { recursive: true });
    const paths: string[] = [];
    for (const name of touched) {
      const file = path.join(this.repository, directory, name);
      const content = files.get(name);
      if (content) await fs.writeFile(file, `${JSON.stringify(sorted(content), null, 2)}\n`, "utf8");
      else await fs.rm(file, { force: true });
      paths.push(path.posix.join(directory, name));
    }
    return this.commitAndPush(paths, message);
  }

  private async commitAndPush(paths: string[], message: string): Promise<string | null> {
    try {
      await this.git(["add", "--all", "--", ...paths]);
      const staged = await this.git(["diff", "--cached", "--quiet", "--", ...paths]).then(() => false, () => true);
      if (!staged) return null;
      // --only commits these paths alone, whatever else is staged in the working copy.
      await this.git(["commit", "--only", "--no-verify", "-m", message, "--", ...paths]);
    } catch (cause) {
      return `Deploy state was saved but not committed: ${errorText(cause)}`;
    }
    if (!await this.upstream()) return "Deploy state was committed, but this branch has no upstream to push to.";
    // Never publish someone's other unpushed commits along with the deploy state.
    const ahead = Number((await this.git(["rev-list", "--count", "@{u}..HEAD"]).catch(() => ({ stdout: "0" }))).stdout.trim());
    if (ahead > 1) return "Deploy state was committed but not pushed, because this branch has other unpushed commits. Push the Tools repository to share it.";
    try { await this.git(["push", "--quiet"], 60_000); return null; }
    catch {
      // The other computer pushed first: replay this commit on top of it and try once more.
      try {
        await this.git(["pull", "--rebase", "--autostash", "--quiet"], 120_000);
        await this.git(["push", "--quiet"], 60_000);
        return null;
      } catch (cause) {
        await this.git(["rebase", "--abort"]).catch(() => undefined);
        return `Deploy state was committed but not pushed: ${errorText(cause)}. Push the Tools repository to share it.`;
      }
    }
  }
}

export function deployedFrom() {
  return os.hostname().replace(/\.local$/, "");
}

function sorted(file: DeployStateFile): DeployStateFile {
  return Object.fromEntries(Object.keys(file).sort().map((key) => [key, file[key]]));
}

function errorText(cause: unknown) {
  const error = cause as { stderr?: string; message?: string };
  return (error.stderr || error.message || String(cause)).trim().split("\n")[0];
}
