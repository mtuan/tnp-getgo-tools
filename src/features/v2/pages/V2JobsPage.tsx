import { ExternalLink, RefreshCw, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AppSettings, BackgroundJob, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function V2JobsPage({ locale, onNavigate }: { locale: AppSettings["locale"]; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const pdfCopy = (locale === "vi" ? vi : en).pdfReimport;
  const [snapshot, setSnapshot] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setSnapshot(await window.getgo.getBackgroundJobs()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 1000);
    return () => window.clearInterval(timer);
  }, [load]);
  if (!snapshot) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingJobs} />;
  const action = async (job: BackgroundJob, kind: "cancel" | "retry" | "delete") => {
    setBusy(`${job.id}:${kind}`); setError(null);
    try { setSnapshot(kind === "cancel" ? await window.getgo.cancelBackgroundJob(job.id) : kind === "retry" ? await window.getgo.retryBackgroundJob(job.id) : await window.getgo.deleteBackgroundJob(job.id)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(null); }
  };
  const columns: ui.DataColumn<BackgroundJob>[] = [
    { key: "job", title: copy.job, render: (job) => job.aiOperation === "content-v3-migration"
      ? <span><strong>{job.name}</strong><small className="ui-table-secondary">{job.description}</small></span>
      : job.aiOperation === "pdf-reimport"
      ? <span><strong>{pdfCopy.action}</strong><small className="ui-table-secondary">{job.aiQuizTitle}</small></span>
      : <span><strong>{job.aiImageFix ? (job.aiImageFix === "only" ? copy.aiFixImagesJob : copy.aiFixImagesAndSolveJob) : job.kind === "ai-question" ? copy.aiQuestionJob.replace("{operation}", job.aiOperation === "revise-static" ? copy.aiReviseStaticOperation : job.aiOperation === "answer" ? copy.aiAnswerOperation : job.aiOperation === "fix" ? copy.aiFixOperation : job.aiOperation === "regenerate" ? copy.aiRegenerateOperation : copy.aiGenerateOperation) : job.name}</strong><small className="ui-table-secondary">{job.kind === "ai-question" ? copy.aiQuestionJobDescription.replace("{number}", job.aiQuestionNumber ?? "—").replace("{quiz}", job.aiQuizTitle ?? "—") : job.description}</small></span> },
    { key: "target", title: copy.target, width: 120, render: (job) => job.target ?? "—" },
    { key: "status", title: copy.status, width: 120, render: (job) => <ui.StatusBadge tone={job.status === "failed" ? "danger" : job.status === "completed" ? "success" : "info"}>{job.status}</ui.StatusBadge> },
    { key: "progress", title: copy.progress, width: 160, render: (job) => job.progressLabel ?? `${job.completed}/${job.total}` },
    { key: "actions", title: "", width: 130, align: "right", render: (job) => <ui.ControlGroup>
      {job.cancellable && <ui.Button variant="icon" color="danger" icon={<Square />} title={copy.cancelJob} aria-label={copy.cancelJob} loading={busy === `${job.id}:cancel`} onClick={() => void action(job, "cancel")} />}
      {job.retryable && <ui.Button variant="icon" icon={<RefreshCw />} title={copy.retryJob} aria-label={copy.retryJob} loading={busy === `${job.id}:retry`} onClick={() => void action(job, "retry")} />}
      {job.kind === "ai-question" && job.route && <ui.Button variant="icon" icon={<ExternalLink />} title={copy.viewResult} aria-label={copy.viewResult} onClick={() => onNavigate(job.route!)} />}
      {!job.cancellable && <ui.Button variant="icon" color="danger" icon={<Trash2 />} title={copy.deleteJob} aria-label={copy.deleteJob} loading={busy === `${job.id}:delete`} onClick={() => void action(job, "delete")} />}
    </ui.ControlGroup> },
  ];
  return <section className="v2-job-page">
    <ui.PageHeader title={copy.jobsTitle} description={copy.jobsDescription} actions={<ui.Button icon={<RefreshCw />} onClick={() => void load()}>{copy.refresh}</ui.Button>} />
    {error && <ui.ErrorFrame message={error} />}
    <ui.DataTable emptyScope="page" rows={snapshot.jobs} columns={columns} rowKey={(job) => job.id} ariaLabel={copy.jobsTitle} emptyText={copy.noJobs} />
  </section>;
}
