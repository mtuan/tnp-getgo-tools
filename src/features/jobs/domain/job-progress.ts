import type { BackgroundJob, DeploymentJobReportStep } from "../../../shared/domain/models.js";

/** How far one task is, from 0 to 1, or undefined when it has no count yet. A failed task is done too. */
export function taskProgress(task: DeploymentJobReportStep): number | undefined {
  if (task.status === "completed" || task.status === "failed") return 1;
  if (task.total && task.total > 0 && task.completed !== undefined)
    return Math.min(1, Math.max(0, task.completed / task.total));
  if (task.status === "pending") return 0;
}

/**
 * How far the whole job is, from 0 to 1, or undefined when nothing tells. Every job and sub-task that knows
 * its total reports a percent: a job with several tasks averages them (a running task counts its own items,
 * e.g. the questions a Dynamic step has finished), a job without its own tasks uses `completed / total`.
 */
export function jobProgress(job: BackgroundJob): number | undefined {
  if (job.status === "completed") return 1;
  const steps = job.report?.steps ?? [];
  const tasks = steps.filter(task => task.status !== "skipped");
  // A job without its own task list is shown with one "operation" task that mirrors job.completed / job.total.
  const ownTasks = !(steps.length === 1 && steps[0].id === "operation");
  if (ownTasks && tasks.length > 1) return tasks.reduce((sum, task) => sum + (taskProgress(task) ?? 0), 0) / tasks.length;
  if (ownTasks && tasks.length === 1 && tasks[0].total) return taskProgress(tasks[0]);
  if (job.total > 0) return Math.min(1, Math.max(0, job.completed / job.total));
}
