import type { AppSettings, BackgroundJob } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import type { DeploymentJobReportStep } from "../../../shared/domain/models";

export function JobTaskStatusBadge({ status, locale }: { status: DeploymentJobReportStep["status"]; locale: AppSettings["locale"] }) {
  const tone = status === "completed" ? "success" : status === "failed" ? "danger"
    : status === "running" ? "primary" : status === "cancelled" ? "warning" : "neutral";
  return <ui.StatusBadge tone={tone}>{(locale === "vi" ? vi : en).jobs.report.statuses[status]}</ui.StatusBadge>;
}

export function jobStatusLabel(status: BackgroundJob["status"], locale: AppSettings["locale"]) {
  return (locale === "vi" ? vi : en).jobs.statuses[status];
}

/** Whole-number percentage for a running job, or undefined when its task count is unknown. */
export function runningJobPercent(job: Pick<BackgroundJob, "status" | "completed" | "total">): number | undefined {
  if (job.status !== "running" || !(job.total > 0)) return undefined;
  // Floor and cap at 99 so a running job never claims 100%.
  return Math.min(99, Math.max(0, Math.floor((job.completed / job.total) * 100)));
}

export function JobStatusBadge({ status, locale, completed, total }: { status: BackgroundJob["status"]; locale: AppSettings["locale"]; completed?: number; total?: number }) {
  const tone = status === "completed"
    ? "success"
    : status === "failed"
      ? "danger"
      : status === "queued" || status === "paused"
        ? "warning"
        : status === "running"
          ? "primary"
          : "neutral";

  const percent = completed === undefined || total === undefined ? undefined : runningJobPercent({ status, completed, total });
  return <ui.StatusBadge tone={tone}>{jobStatusLabel(status, locale)}{percent !== undefined && ` ${percent}%`}</ui.StatusBadge>;
}
