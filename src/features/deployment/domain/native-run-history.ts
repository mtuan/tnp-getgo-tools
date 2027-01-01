import type { BackgroundJob, NativeRunHistory } from "../../../shared/domain/models.js";

const sameTask = (left: Pick<BackgroundJob, "operation" | "component" | "target">, right: Pick<BackgroundJob, "operation" | "component" | "target">) =>
  left.operation === right.operation && left.component === right.component && left.target === right.target;

/**
 * Adds finished jobs to the last success and last failure of each native task (operation, platform, environment).
 * Kept apart from the job list, so clearing or deleting jobs doesn't lose when a store build was last published.
 * Cancelled jobs count as neither. Returns the same array when nothing changed.
 */
export function recordNativeRuns(history: NativeRunHistory[], jobs: BackgroundJob[]): NativeRunHistory[] {
  let next = history;
  for (const job of jobs) {
    if ((job.status !== "completed" && job.status !== "failed") || !job.finishedAt || !job.operation || !job.component || !job.target) continue;
    const key = job.status === "completed" ? "lastSuccess" : "lastFailure";
    const current = next.find(item => sameTask(item, job));
    const known = current?.[key];
    if (known && known.finishedAt >= job.finishedAt) continue;
    const updated: NativeRunHistory = {
      ...(current ?? { operation: job.operation, component: job.component, target: job.target }),
      [key]: {
        jobId: job.id, finishedAt: job.finishedAt, version: job.version, buildNumber: job.buildNumber,
        ...(job.status === "failed" ? { error: job.error } : {}),
      },
    };
    next = current ? next.map(item => item === current ? updated : item) : [...next, updated];
  }
  return next;
}
