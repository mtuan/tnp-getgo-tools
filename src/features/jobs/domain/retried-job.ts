import type { BackgroundJob } from "../../../shared/domain/models.js";

const active = new Set(["queued", "running", "paused"]);
type RetriedFields = Pick<BackgroundJob, "id" | "kind" | "createdAt" | "name" | "description" | "status">;

/**
 * The job that now carries on a retried `job`, when it is not `job` itself:
 * a new job of the same kind that was not in `before` (newest first), or else an active job of the same kind,
 * name and description that already does the same work (managers return it instead of starting a duplicate).
 */
export function retriedJob<T extends RetriedFields>(job: T, before: ReadonlySet<string>, after: readonly T[]): T | undefined {
  const others = after.filter(item => item.id !== job.id && item.kind === job.kind)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const self = after.find(item => item.id === job.id);
  return others.find(item => !before.has(item.id))
    ?? (self && active.has(self.status) ? undefined
      : others.find(item => active.has(item.status) && item.name === job.name && item.description === job.description));
}
