import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ContentV3DeployTarget } from "../domain/content-v3-deploy.js";
import { commitTrackedFiles, deployStateDirectory, gitIn } from "../../deployment/main/git-tracked-state.js";
import { mergeStateFiles, newestEntryPerItem, stateFileName, type DeployStateEntry, type DeployStateFile } from "../domain/deploy-state-file.js";
import { environmentDeployName } from "../../../shared/domain/environments.js";


/** The deploy folder of each target under configs/deploys (the same names the backend deploy uses). */

/**
 * Content V3 deploy state tracked in the Tools repository, so every computer sees what any computer deployed:
 * configs/deploys/<target>/deploy-state/content-v3/<top-level folder>.json, one entry per folder or quiz path.
 * Reading merges this computer's files with the remote branch's (fetched, never checked out), newest entry winning.
 * After a deploy, Tools commits only these files and pushes them.
 */
export class GitDeployState {
  private readonly git: ReturnType<typeof gitIn>;

  constructor(private readonly repository: string) {
    this.git = gitIn(repository);
  }

  private relativeDirectory(target: ContentV3DeployTarget) {
    return path.posix.join(deployStateDirectory(environmentDeployName(target)), "content-v3");
  }


  private async upstream(): Promise<string | null> {
    return this.git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).then(({ stdout }) => stdout.trim() || null, () => null);
  }

  /** Fetches the remote branch so the other computer's deploys show. Offline or slow networks fall back to local files. */
  private fetchedAt = 0;

  /** Fetches the upstream branch so other computers' deploys show. Page loads reuse a fetch from the last minute. */
  async fetch(force = false): Promise<void> {
    if (!force && Date.now() - this.fetchedAt < 60_000) return;
    const upstream = await this.upstream();
    if (!upstream) return;
    const [remote, ...branch] = upstream.split("/");
    await this.git(["fetch", "--quiet", remote, branch.join("/")], 20_000).then(() => { this.fetchedAt = Date.now(); }, () => undefined);
  }

  /** What is deployed, by content path: one entry per folder or quiz, also after it moved to another folder. */
  async read(target: ContentV3DeployTarget): Promise<Map<string, DeployStateEntry>> {
    return newestEntryPerItem(await this.readPaths(target));
  }

  /** Every recorded path, including old paths of items that moved. */
  private async readPaths(target: ContentV3DeployTarget): Promise<Map<string, DeployStateEntry>> {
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

  private writing: Promise<unknown> = Promise.resolve();

  /**
   * Writes the given entries (null removes one) into the per-folder files, merged with what is already known,
   * then commits this target's state files and pushes. Returns a note when the push could not finish, for the job
   * page. With `commit: false` it only writes, so a deploy saves each quiz as it lands and a restart loses nothing;
   * the next commit for the target picks those files up. Writes are serialized, so parallel quizzes do not race.
   */
  async record(target: ContentV3DeployTarget, changes: Map<string, DeployStateEntry | null>, message: string, options: { commit?: boolean } = {}): Promise<string | null> {
    const next = this.writing.then(() => this.write(target, changes, message, options.commit !== false));
    this.writing = next.catch(() => undefined);
    return next;
  }

  private async write(target: ContentV3DeployTarget, changes: Map<string, DeployStateEntry | null>, message: string, commit: boolean): Promise<string | null> {
    const directory = this.relativeDirectory(target);
    if (!changes.size && !commit) return null;
    const recorded = await this.readPaths(target);
    const current = newestEntryPerItem(recorded);
    for (const [key, entry] of changes) {
      if (entry) current.set(key, entry);
      else current.delete(key);
    }
    const known = newestEntryPerItem(current);
    // The files of old paths are rewritten too, so a moved item's old entry goes away.
    const touched = new Set([...changes.keys(), ...[...recorded.keys()].filter((key) => !known.has(key))].map(stateFileName));
    const files = new Map<string, DeployStateFile>();
    for (const [key, entry] of known) {
      const name = stateFileName(key);
      if (!touched.has(name)) continue;
      files.set(name, { ...files.get(name), [key]: entry });
    }
    await fs.mkdir(path.join(this.repository, directory), { recursive: true });
    for (const name of touched) {
      const file = path.join(this.repository, directory, name);
      const content = files.get(name);
      if (content) await fs.writeFile(file, `${JSON.stringify(sorted(content), null, 2)}\n`, "utf8");
      else await fs.rm(file, { force: true });
    }
    if (!commit) return null;
    // Every state file of the target, so files an interrupted deploy wrote but never committed go in too.
    const names = new Set([...touched, ...(await fs.readdir(path.join(this.repository, directory)).catch(() => [] as string[])).filter((name) => name.endsWith(".json"))]);
    return commitTrackedFiles(this.repository, [...names].map((name) => path.posix.join(directory, name)), message);
  }
}

export function deployedFrom() {
  return os.hostname().replace(/\.local$/, "");
}

function sorted(file: DeployStateFile): DeployStateFile {
  return Object.fromEntries(Object.keys(file).sort().map((key) => [key, file[key]]));
}

