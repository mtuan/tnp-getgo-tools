import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, Copy, FileSearch, FileText, Play, RotateCcw, Square } from "lucide-react";
import type { AppSettings, BackgroundJob, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import { retriedJob } from "../domain/retried-job";
import { localizedText } from "../../../shared/domain/localized-text";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { aiCliProvidersLabel } from "../../../shared/domain/ai-cli-provider";
import { JobStatusBadge, JobTaskStatusBadge } from "../components/JobStatusBadge";
import { activeJob, jobDuration, relativeJobTime } from "../components/job-format";
import { jobProgress } from "../domain/job-progress";

function taskProgress(task: NonNullable<BackgroundJob["report"]>["steps"][number]) {
  if (task.status === "completed") return 1;
  if (task.total && task.completed !== undefined) return Math.min(1, Math.max(0, task.completed / task.total));
}

export function JobDetailPage({ id, locale, onNavigate, routeBase = "/jobs" }: {
  id: string;
  locale: AppSettings["locale"];
  onNavigate(route: string): void;
  routeBase?: "/jobs" | "/v2/jobs";
}) {
  const copy = (locale === "vi" ? vi : en).jobs;
  const [job, setJob] = useState<BackgroundJob | null | undefined>();
  const toast = ui.useToast();
  const [retryingTask, setRetryingTask] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [sourceRoute, setSourceRoute] = useState<string | null>(null);
  useEffect(() => { void window.getgo.getJobSourceRoute(id).then(setSourceRoute, () => setSourceRoute(null)); }, [id]);
  const load = useCallback(() => void window.getgo.getBackgroundJobs().then(value => setJob(value.jobs.find(item => item.id === id) ?? null)), [id]);
  const pollingActive = Boolean(job && activeJob(job));
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(load, pollingActive ? 750 : 2500);
    return () => window.clearInterval(timer);
  }, [pollingActive, load]);
  // While the job loads, the route header shows its name as a skeleton and the overview keeps its labels.
  if (job === undefined) return <section className="job-detail-page" aria-busy="true">
    <ui.AccordionSection preferenceKey="job-detail:overview" title={copy.overview} expanded><dl className="job-detail-summary">
      {[copy.status, copy.started, copy.time, copy.description].map((label, index) => <div key={label}><dt>{label}</dt>
        <dd><ui.Skeleton width={index === 3 ? "min(24em, 100%)" : "6em"} label={index === 0 ? copy.loadingJob : undefined} /></dd></div>)}
    </dl></ui.AccordionSection>
  </section>;
  if (job === null) return <ui.ErrorFrame message={copy.notFound} />;
  // The exact page (path and query) that started the job, recorded when it started. Jobs from before that was
  // recorded have none, so they show only "View result" rather than a guessed page. Every job has a View result
  // (see jobResultRoute); when it is the source page too, only View result is shown.
  const source = sourceRoute;
  // A retry that creates a new job (rather than restarting this one) opens that job's page.
  const showRetried = async (retry: () => Promise<BackgroundJobsSnapshot>) => {
    const before = new Set((await window.getgo.getBackgroundJobs()).jobs.map(item => item.id));
    const next = await retry();
    const created = retriedJob(job, before, next.jobs);
    if (created) onNavigate(`${routeBase}/${encodeURIComponent(created.id)}`);
    else setJob(next.jobs.find(item => item.id === id) ?? job);
  };
  const act = async (action: "cancel" | "retry" | "resume") => {
    setBusy(true);
    try {
      if (action === "retry") await showRetried(() => window.getgo.retryBackgroundJob(job.id));
      else if (action === "resume") { const next = await window.getgo.resumeBackgroundJob(job.id); setJob(next.jobs.find(item => item.id === id) ?? job); }
      else { const next = await window.getgo.cancelBackgroundJob(job.id); setJob(next.jobs.find(item => item.id === id) ?? job); }
    } catch (error) {
      toast.show({ title: action === "retry" ? copy.retryFailed : copy.cancelFailed, description: error instanceof Error ? error.message : String(error), variant: "error" });
    } finally { setBusy(false); }
  };
  const migration = job.aiOperation === "content-v3-migration";
  const retryTask = async (taskId: string) => {
    setRetryingTask(taskId);
    try {
      await showRetried(() => window.getgo.retryBackgroundJobTask(job.id, taskId));
    } catch (error) {
      toast.show({ title: copy.retryTaskFailed, description: error instanceof Error ? error.message : String(error), variant: "error" });
    } finally {
      setRetryingTask(null);
    }
  };
  const tasks = (job.report?.steps ?? []).filter(task => !migration || task.status !== "skipped" ||
    !task.details.some(detail => ["Deprecated quiz.", "No source PDF.", "Already migrated to content-v3."].includes(detail)));
  const percentFormatter = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const percent = (fraction: number) => percentFormatter.format(Math.floor(fraction * 100 + 1e-9) / 100);
  const migrationTasks = tasks.filter(task => task.status !== "skipped");
  // Every job shows its overall percent when it is known (see jobProgress); a migration averages only its real quizzes.
  const overall = migration && migrationTasks.length
    ? migrationTasks.reduce((sum, task) => sum + (taskProgress(task) ?? 0), 0) / migrationTasks.length
    : jobProgress(job);
  // Question counts summed over the quiz tasks, shown next to the percentage.
  const questionTotal = migration ? migrationTasks.reduce((sum, task) => sum + (task.total ?? 0), 0) : 0;
  const questionsDone = migrationTasks.reduce((sum, task) =>
    sum + (task.status === "completed" ? task.total ?? task.completed ?? 0 : task.completed ?? 0), 0);
  const refusedCount = tasks.reduce((sum, task) => sum + (task.refused?.length ?? 0), 0);
  const logs = job.logs ?? [];
  const detailTask = tasks.find(task => task.id === detailTaskId);
  const taskLogs = detailTask ? logs.filter(entry => entry.message.startsWith(`${detailTask.id}: `)) : [];
  const taskDetail = taskLogs.length
    ? taskLogs.map(entry => `[${entry.timestamp}] ${entry.message.slice(detailTask!.id.length + 2)}`).join("\n")
    : detailTask?.details.join("\n") ?? "";
  const logText = logs.map(entry => `[${entry.timestamp}] ${entry.message}`).join("\n");
  return <section className="job-detail-page">
    <ui.PageHeader eyebrow={copy.eyebrow} title={job.name} breadcrumbs={routeBase === "/v2/jobs" ? undefined /* the v2 route header adds Jobs */ : [{ label: copy.title, onClick: () => onNavigate(routeBase) }]} actions={<ui.ControlGroup>{source && source !== job.route && <ui.Button icon={<ArrowLeft />} title={source} onClick={() => onNavigate(source)}>{copy.backToSource}</ui.Button>}{job.status === "paused" && <ui.Button variant="solid" color="primary" icon={<Play />} loading={busy} onClick={() => void act("resume")}>{copy.continueJob}</ui.Button>}{activeJob(job) && <ui.Button color="danger" icon={<Square />} loading={busy} onClick={() => void act("cancel")}>{copy.cancel}</ui.Button>}{job.retryable && <ui.Button color="primary" icon={<RotateCcw />} loading={busy} onClick={() => void act("retry")}>{copy.retry}</ui.Button>}{job.route && <ui.Button variant="solid" color="primary" icon={<ArrowUpRight />} onClick={() => onNavigate(job.route!)}>{copy.viewResult}</ui.Button>}</ui.ControlGroup>} />
    {Boolean(job.aiRejected?.length) && <ui.Banner tone="warning">{(locale === "vi" ? vi : en).rejectedProposal.jobBanner} {job.aiRejected!.join(" ")}</ui.Banner>}
    {refusedCount > 0 && <ui.Banner tone="warning">{copy.refusedBanner.replace("{count}", String(refusedCount))}</ui.Banner>}
    <ui.AccordionSection preferenceKey="job-detail:overview" title={copy.overview} expanded><dl className="job-detail-summary"><div><dt>{copy.status}</dt><dd><JobStatusBadge locale={locale} status={job.status} /></dd></div><div><dt>{copy.started}</dt><dd>{relativeJobTime(job.startedAt ?? job.createdAt, locale)}</dd></div><div><dt>{copy.time}</dt><dd>{jobDuration(job)}</dd></div><div><dt>{copy.description}</dt><dd>{job.description}</dd></div>{job.aiProviders?.length ? <div><dt>{copy.aiProvider}</dt><dd>{aiCliProvidersLabel(job.aiProviders)}</dd></div> : null}{overall !== undefined && <div><dt>{copy.progress}</dt><dd>{percent(overall)}{questionTotal > 0 && <> · {copy.questionProgress.replace("{done}", String(questionsDone)).replace("{total}", String(questionTotal))}</>}</dd></div>}</dl></ui.AccordionSection>
    {tasks.length > 0 && <ui.AccordionSection preferenceKey="job-detail:tasks" title={copy.tasks} expanded>
      <ul className="job-detail-tasks">{tasks.map(task => {
        const label = task.topicTitle
          ? `${localizedText(task.topicTitle, locale)} / ${task.id.split("/").at(-1)}`
          : task.label;
        const detail = task.details.at(-1);
        const progress = taskProgress(task);
        const resultRoute = task.resultRoute ?? (migration && task.status === "completed" && /^[a-z][a-z0-9_-]*\/[a-z][a-z0-9_-]*$/.test(task.id)
          ? `/v2/topics/content-v3/${task.id.replace("/", "/quizzes/")}?tab=questions`
          : undefined);
        return <li key={task.id}>
          <div className="job-detail-task-description">
            <strong title={label}>{label}</strong>
            {detail && <small title={detail}>{detail}</small>}
          </div>
          <ui.ControlGroup>
            {task.startedAt && (task.status === "running" || task.finishedAt) &&
              <small aria-label={copy.time}>{jobDuration({ createdAt: task.startedAt, finishedAt: task.finishedAt })}</small>}
            {progress !== undefined && <small aria-label={`${copy.progress} ${percent(progress)}`}>{percent(progress)}</small>}
            <JobTaskStatusBadge status={task.status} locale={locale} />
            {task.status === "failed" && <ui.Button variant="icon" icon={<FileText size={16} />}
              title={copy.taskDetails} aria-label={`${copy.taskDetails} · ${label}`}
              onClick={() => setDetailTaskId(task.id)} />}
            {migration && job.status === "running" && task.status === "failed" && task.finishedAt && <ui.Button variant="icon" icon={<RotateCcw size={16} />}
              title={copy.retryTask} aria-label={`${copy.retryTask} · ${label}`}
              disabled={retryingTask !== null} loading={retryingTask === task.id}
              onClick={() => void retryTask(task.id)} />}
            {task.resultFile && task.status !== "failed" && <ui.Button variant="icon" icon={<FileSearch size={16} />}
              title={`${copy.openTaskFile}: ${task.resultFile}`} aria-label={`${copy.openTaskFile} · ${label}`}
              onClick={() => void window.getgo.openBackgroundJobTaskFile(job.id, task.id).catch(error =>
                toast.show({ title: copy.openTaskFileFailed, description: error instanceof Error ? error.message : String(error), variant: "error" }))} />}
            {resultRoute && <ui.Button variant="icon" icon={<ArrowUpRight size={16} />}
              title={copy.viewResult} aria-label={`${copy.viewResult} · ${label}`}
              onClick={() => onNavigate(resultRoute)} />}
          </ui.ControlGroup>
          {task.status === "running" && <progress aria-label={label}
            max={1} value={progress} />}
          {Boolean(task.refused?.length) && <ul className="job-detail-refused">{task.refused!.map(item => <li key={item.route}>
            <span><strong>{item.label}</strong> {item.reason}</span>
            <ui.Button aria-label={`${copy.compareRefused} · ${item.label}`} onClick={() => onNavigate(item.route)}>{copy.compareRefused}</ui.Button>
          </li>)}</ul>}
        </li>;
      })}</ul>
    </ui.AccordionSection>}
    <ui.AccordionSection preferenceKey="job-detail:logs" title={copy.logs} expanded={false} actions={<ui.Button icon={<Copy />} disabled={!logText} onClick={() => void window.getgo.copyText(logText)}>{copy.copyLogs}</ui.Button>}><pre className="job-detail-logs">{logText || copy.noLogs}</pre></ui.AccordionSection>
    {detailTask && <ui.DialogFrame presentation="modal" title={copy.taskDetails} busy={false} error={null}
      onClose={() => setDetailTaskId(null)} onSubmit={event => event.preventDefault()}
      footer={<>
        <ui.Button variant="outline" onClick={() => setDetailTaskId(null)}>{copy.close}</ui.Button>
        <ui.Button icon={<Copy />} disabled={!taskDetail} onClick={() => void window.getgo.copyText(taskDetail)}>{copy.copyLogs}</ui.Button>
      </>}>
      <strong>{detailTask.label}</strong>
      <pre className="job-detail-logs">{taskDetail || copy.noLogs}</pre>
    </ui.DialogFrame>}
  </section>;
}
