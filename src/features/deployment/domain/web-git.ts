/** Git state of the local GetGo Web checkout, shown in the Web page's Local testing section. */

export interface WebGitChangedFile {
  path: string;
  /** Two-letter porcelain code, e.g. " M", "??", "D ". */
  code: string;
}

export interface WebGitBranchHead {
  /** Branch name without the remote prefix. */
  name: string;
  committedAt: string;
  author: string;
  subject: string;
}

export interface WebGitStatus {
  repositoryPath: string;
  /** Null on a detached HEAD. */
  branch: string | null;
  upstream: string | null;
  /** Local commits not on the upstream. */
  ahead: number;
  /** Upstream commits not in the local branch. */
  behind: number;
  head: { hash: string; subject: string; committedAt: string } | null;
  changes: WebGitChangedFile[];
  /** Remote branches whose last commit is newer than the current branch's, newest first. */
  newerBranches: WebGitBranchHead[];
  fetchedAt: string | null;
  /** Why the remote could not be checked, when fetch failed. */
  fetchError: string | null;
}

/** A long git step on the Web checkout. Each runs as a background job on the Jobs page. */
export type WebGitJobRequest =
  | { operation: "fetch" }
  | { operation: "pull"; clearViteCache: boolean }
  | { operation: "switch"; branch: string; clearViteCache: boolean }
  /** Commits these files (all the changes shown when it started) and pushes; with no files, only pushes. */
  | { operation: "commit"; files: string[]; message: string }
  | { operation: "summarize" };

export type WebGitJobOperation = WebGitJobRequest["operation"];

export interface WebGitFileSummary {
  path: string;
  /** What changed, in one short sentence. */
  what: string;
  /** Why, as far as the diff and code show. */
  why: string;
}

export interface WebGitChangeSummary {
  files: WebGitFileSummary[];
  /** A short commit message for all the changed files together. */
  message: string;
  provider?: "codex" | "claude-code";
}

export interface WebGitSummaryState {
  summary: WebGitChangeSummary;
  /** Files still waiting for an AI summary. */
  pending: string[];
  complete: boolean;
}

export interface WebGitDesktopApi {
  /** Local git state of the Web checkout (fast; the remote is checked by a "fetch" job). */
  getWebGitStatus(): Promise<WebGitStatus>;
  /** Saved AI summaries for the current changes (fast; missing ones come from a "summarize" job). */
  getWebGitSummary(): Promise<WebGitSummaryState>;
  /** Starts a git job, or returns the active job doing the same thing. */
  startWebGitJob(request: WebGitJobRequest): Promise<{ id: string }>;
}

/** Parses `git status --porcelain=v1 -z` output into changed files. */
export function parsePorcelainStatus(output: string): WebGitChangedFile[] {
  const entries = output.split("\0");
  const files: WebGitChangedFile[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    files.push({ code, path: entry.slice(3) });
    // A rename or copy is followed by its original path, which is not a separate change.
    if (code[0] === "R" || code[0] === "C") index += 1;
  }
  return files;
}

/**
 * Remote branches with a newer last commit than the current branch's, newest first. `refs` is
 * `git for-each-ref --format=%(refname:short)%00%(committerdate:iso-strict)%00%(authorname)%00%(subject)` output.
 */
export function newerRemoteBranches(refs: string, remote: string, currentBranch: string | null, currentCommittedAt: string | null): WebGitBranchHead[] {
  const since = currentCommittedAt ? Date.parse(currentCommittedAt) : 0;
  return refs.split("\n").filter(Boolean).map((line) => {
    const [ref, committedAt, author, subject] = line.split("\0");
    return { ref, name: ref.startsWith(`${remote}/`) ? ref.slice(remote.length + 1) : "", committedAt, author, subject: subject ?? "" };
  })
    .filter((branch) => branch.name && branch.name !== "HEAD" && branch.name !== currentBranch && Date.parse(branch.committedAt) > since)
    .sort((left, right) => Date.parse(right.committedAt) - Date.parse(left.committedAt))
    .map(({ name, committedAt, author, subject }) => ({ name, committedAt, author, subject }));
}

/** Only plain relative paths that the status listed can be committed. */
export function validCommitFiles(files: unknown, changes: readonly WebGitChangedFile[]): string[] {
  if (!Array.isArray(files) || !files.length) throw new Error("Choose at least one file to commit.");
  const listed = new Set(changes.map((change) => change.path));
  return files.map((file) => {
    if (typeof file !== "string" || !listed.has(file)) throw new Error(`Not a changed file: ${String(file)}`);
    return file;
  });
}

export function parseWebGitJobRequest(value: unknown): WebGitJobRequest {
  const input = value as Record<string, unknown> | null;
  if (!input || typeof input !== "object") throw new Error("Invalid git job.");
  if (input.operation === "fetch" || input.operation === "summarize") return { operation: input.operation };
  if (input.operation === "pull") return { operation: "pull", clearViteCache: input.clearViteCache === true };
  if (input.operation === "switch") {
    if (typeof input.branch !== "string" || !input.branch || input.branch.startsWith("-")) throw new Error("Choose a branch.");
    return { operation: "switch", branch: input.branch, clearViteCache: input.clearViteCache === true };
  }
  if (input.operation === "commit") {
    const files = Array.isArray(input.files) ? input.files.filter((file): file is string => typeof file === "string") : [];
    if (typeof input.message !== "string" || (files.length && !input.message.trim())) throw new Error("Enter a commit message.");
    return { operation: "commit", files, message: input.message };
  }
  throw new Error("Invalid git job.");
}
