import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import type { AppSettings, BackgroundJob } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { JobStatusBadge } from "./JobStatusBadge";
import { jobDuration, relativeJobTime } from "./job-format";

const checkedKey = "getgo-tools:checked-job-statuses";
const stateOf = (job: BackgroundJob) => job.status;
const readChecked = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(checkedKey) ?? "{}"); } catch { return {}; } };

export function JobsNotificationCenter({ locale, onNavigate }: { locale: AppSettings["locale"]; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).jobs;
  const [jobs, setJobs] = useState<BackgroundJob[]>([]);
  const [checked, setChecked] = useState(readChecked);
  const load = useCallback(() => void window.getgo.getBackgroundJobs().then(value => setJobs(value.jobs)).catch(() => undefined), []);
  const hasActiveJobs = jobs.some(job => ["queued", "running", "paused"].includes(job.status));
  useEffect(() => { load(); const timer = window.setInterval(load, hasActiveJobs ? 750 : 2500); return () => window.clearInterval(timer); }, [hasActiveJobs, load]);
  const unread = useMemo(() => jobs.filter(job => checked[job.id] !== stateOf(job)), [checked, jobs]);
  const saveChecked = (next: Record<string, string>) => { setChecked(next); try { localStorage.setItem(checkedKey, JSON.stringify(next)); } catch { /* optional */ } };
  const open = (job: BackgroundJob, close: () => void) => { saveChecked({ ...checked, [job.id]: stateOf(job) }); close(); onNavigate(`/v2/jobs/${encodeURIComponent(job.id)}`); };
  return <ui.Popover label={copy.notifications} width={390} className="route-header-popover" trigger={props => <ui.Button {...props} className="route-common-action jobs-notification-trigger" variant="icon" icon={<Bell size={17} />} aria-label={copy.notifications} title={copy.notifications}>{unread.length > 0 && <span className="jobs-notification-count">{unread.length > 99 ? "99+" : unread.length}</span>}</ui.Button>}>
    {({ close }) => <div className="jobs-notification-menu">
      <header><div><strong>{copy.title}</strong><small>{unread.length ? copy.unread.replace("{count}", String(unread.length)) : copy.upToDate}</small></div><ui.Button variant="icon" icon={<CheckCheck />} title={copy.markAllRead} aria-label={copy.markAllRead} disabled={!unread.length} onClick={() => saveChecked(Object.fromEntries(jobs.map(job => [job.id, stateOf(job)])))} /></header>
      <div className="jobs-notification-list">{jobs.slice(0, 5).map(job => <button className={checked[job.id] !== stateOf(job) ? "is-unread" : ""} type="button" key={job.id} onClick={() => open(job, close)}><span><strong>{job.name}</strong><small>{relativeJobTime(job.createdAt, locale)} · {jobDuration(job)}</small></span><JobStatusBadge locale={locale} status={job.status} completed={job.completed} total={job.total} /></button>)}{!jobs.length && <ui.EmptyState scope="section" title={copy.empty} description={copy.listDescription} />}</div>
      <footer><ui.Button onClick={() => { close(); onNavigate("/v2/jobs"); }}>{copy.viewAll}</ui.Button></footer>
    </div>}
  </ui.Popover>;
}
