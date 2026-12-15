import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Deploy state tracked in git, per target: configs/deploys/<target>/deploy-state. */
export function deployStateDirectory(targetName: string) {
  return path.posix.join("configs", "deploys", targetName, "deploy-state");
}

export function gitIn(repository: string) {
  return (args: string[], timeout = 30_000) => run("git", args, { cwd: repository, timeout, maxBuffer: 32 * 1024 * 1024 });
}

function errorText(cause: unknown) {
  const error = cause as { stderr?: string; message?: string };
  return (error.stderr || error.message || String(cause)).trim().split("\n")[0];
}

/**
 * Commits only the given deploy-state files (whatever else is staged or changed stays as it is) and pushes them,
 * so every computer sees what was deployed. Returns null when done, or a note saying what is left to do by hand.
 */
export async function commitTrackedFiles(repository: string, paths: string[], message: string): Promise<string | null> {
  const git = gitIn(repository);
  try {
    await git(["add", "--all", "--", ...paths]);
    const staged = await git(["diff", "--cached", "--quiet", "--", ...paths]).then(() => false, () => true);
    if (!staged) return null;
    await git(["commit", "--only", "--no-verify", "-m", message, "--", ...paths]);
  } catch (cause) {
    return `Deploy state was saved but not committed: ${errorText(cause)}`;
  }
  const upstream = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).then(({ stdout }) => stdout.trim(), () => "");
  if (!upstream) return "Deploy state was committed, but this branch has no upstream to push to.";
  // Never publish someone's other unpushed commits along with the deploy state.
  const ahead = Number((await git(["rev-list", "--count", "@{u}..HEAD"]).catch(() => ({ stdout: "0" }))).stdout.trim());
  if (ahead > 1) return "Deploy state was committed but not pushed, because this branch has other unpushed commits. Push the Tools repository to share it.";
  try { await git(["push", "--quiet"], 60_000); return null; }
  catch {
    // The other computer pushed first: replay this commit on top of it and try once more.
    try {
      await git(["pull", "--rebase", "--autostash", "--quiet"], 120_000);
      await git(["push", "--quiet"], 60_000);
      return null;
    } catch (cause) {
      await git(["rebase", "--abort"]).catch(() => undefined);
      return `Deploy state was committed but not pushed: ${errorText(cause)}. Push the Tools repository to share it.`;
    }
  }
}
