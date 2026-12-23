import { useEffect, useState } from "react";
import { ExternalLink, Eye, Pause as PauseIcon, Play, RotateCcw, Trash2, X } from "lucide-react";
import type { AppSettings, BackgroundJob } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { DeploymentJobReportDrawer } from "../../deployment/components/DeploymentJobReportDrawer";
import { JobStatusBadge } from "./JobStatusBadge";
import { jobProgress } from "../domain/job-progress";
import { aiCliProvidersLabel } from "../../../shared/domain/ai-cli-provider";
import { aiProviderFailureSummary } from "../../ai/components/AiProviderStatus";

export type BackgroundJobAction = "pause" | "resume" | "cancel" | "retry" | "delete";
export type BusyBackgroundJobAction = { jobId: string; action: BackgroundJobAction } | null;

function durationLabel(job: BackgroundJob, now: number) {
  if (!job.startedAt) return "—";
  const start = Date.parse(job.startedAt);
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export function BackgroundJobsTable({
  locale,
  rows,
  busyAction,
  emptyText,
  ariaLabel,
  onAction,
  onOpenRoute,
  onOpenJob,
  openReportOnRowClick = false,
  loading = false,
}: {
  locale: AppSettings["locale"];
  /** While the jobs load: the table's columns with skeleton rows. */
  loading?: boolean;
  rows: BackgroundJob[];
  busyAction: BusyBackgroundJobAction;
  emptyText: string;
  ariaLabel: string;
  onAction(job: BackgroundJob, action: BackgroundJobAction): void;
  onOpenRoute?(route: string): void;
  onOpenJob?(job: BackgroundJob): void;
  openReportOnRowClick?: boolean;
}) {
  const copy = (locale === "vi" ? vi : en).jobs;
  const [now, setNow] = useState(Date.now());
  const [reportJobId, setReportJobId] = useState<string | null>(null);
  const reportJob = reportJobId ? rows.find(job => job.id === reportJobId) ?? null : null;
  const hasActive = rows.some((job) => ["queued", "running", "paused"].includes(job.status));
  const isBusy = (job: BackgroundJob, action: BackgroundJobAction) => busyAction?.jobId === job.id && busyAction.action === action;
  useEffect(() => {
    if (!hasActive) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActive]);
  const jobKind = (job: BackgroundJob) => job.kind === "ai-question" || job.kind === "ai-migrate" ? copy.aiMigration : job.kind === "publish" ? copy.publishing : job.kind === "amc-import" ? copy.amcImport : job.kind === "source-pdf-sync" ? copy.sourcePdfSync : job.kind === "web-git" ? copy.webGit : job.kind === "contest-schedule" ? copy.contestSchedule : copy.webDeployment;
  const columns: ui.DataColumn<BackgroundJob>[] = [
    { key: "name", title: copy.name, width: "22%", render: (job) => <div className="job-table-name"><strong>{job.name}</strong><small>{[jobKind(job), aiCliProvidersLabel(job.aiProviders)].filter(Boolean).join(" · ")}</small></div> },
    { key: "description", title: copy.description, render: (job) => <div className="job-table-description"><span>{job.description}</span>{["queued", "running", "paused"].includes(job.status) && job.progressLabel && <small className="job-table-current-step">{job.progressLabel}</small>}{job.status === "paused" && job.autoResumeAt && <small className="job-table-current-step">{copy.autoResumeAt.replace("{time}", new Date(job.autoResumeAt).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", { hour: "numeric", minute: "2-digit" }))}</small>}{job.error && <small className="job-table-error" title={job.error}>{(jobKind(job) === copy.aiMigration && aiProviderFailureSummary(job.error, locale)) || job.error}</small>}</div> },
    { key: "status", title: copy.status, width: 120, render: (job) => <JobStatusBadge status={job.status} locale={locale} /> },
    { key: "progress", title: copy.progress, width: 190, render: (job) => { const fraction = jobProgress(job); const known = fraction !== undefined; const percent = known ? Math.min(100, Math.floor(fraction * 100 + 1e-9)) : 0; return <div className="job-table-progress"><div><progress max={100} {...(known ? { value: percent } : {})} />{known && <strong>{percent}%</strong>}</div><small>{job.total > 0 ? `${job.completed}/${job.total}` : "—"}</small></div>; } },
    { key: "time", title: copy.time, width: 90, align: "right", render: (job) => <span className="job-table-time">{durationLabel(job, now)}</span> },
    { key: "actions", title: copy.action, width: openReportOnRowClick ? 190 : 230, align: "right", render: (job) => { const executionAction = job.status === "paused" ? "resume" : "pause"; return <div className="job-table-actions" onClick={openReportOnRowClick ? (event) => event.stopPropagation() : undefined}>{!openReportOnRowClick && <ui.TableActionButton color="neutral" icon={<Eye />} aria-label={copy.viewReport} title={copy.viewReport} onClick={() => setReportJobId(job.id)} />}{job.cancellable ? <>{job.pausable !== false && <ui.TableActionButton color="neutral" icon={job.status === "paused" ? <Play /> : <PauseIcon />} loading={isBusy(job, executionAction)} disabled={busyAction?.jobId === job.id} aria-label={job.status === "paused" ? copy.resume : copy.pause} title={job.status === "paused" ? copy.resume : copy.pause} onClick={() => onAction(job, executionAction)} />}<ui.TableActionButton color="danger" icon={<X />} loading={isBusy(job, "cancel")} disabled={busyAction?.jobId === job.id && !isBusy(job, "cancel")} aria-label={copy.cancel} title={copy.cancel} onClick={() => onAction(job, "cancel")} /></> : <>{job.retryable && <ui.TableActionButton color="primary" icon={<RotateCcw />} loading={isBusy(job, "retry")} disabled={busyAction?.jobId === job.id && !isBusy(job, "retry")} aria-label={copy.retry} title={copy.retry} onClick={() => onAction(job, "retry")} />}{job.route && onOpenRoute && <ui.TableActionButton color="neutral" icon={<ExternalLink />} aria-label={copy.open} title={copy.open} onClick={() => onOpenRoute(job.route!)} />}<ui.TableActionButton color="danger" icon={<Trash2 />} aria-label={copy.delete} title={copy.delete} loading={isBusy(job, "delete")} disabled={busyAction?.jobId === job.id && !isBusy(job, "delete")} onClick={() => onAction(job, "delete")} /></>}</div>; } },
  ];
  return <><ui.DataTable preferenceKey="background-jobs" horizontalScroll ariaLabel={ariaLabel} loading={loading} rows={rows} columns={columns} rowKey={(job) => job.id} emptyText={emptyText} onRowClick={onOpenJob ?? (openReportOnRowClick ? (job) => setReportJobId(job.id) : undefined)} />{reportJob && <DeploymentJobReportDrawer locale={locale} job={reportJob} onClose={() => setReportJobId(null)} />}</>;
}
