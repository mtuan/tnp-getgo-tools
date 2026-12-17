import { ArrowDownToLine, GitBranch, GitCommitHorizontal, RefreshCw, Shuffle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJob, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import { relativeTime } from "../../../shared/domain/relative-time";
import type { WebGitJobRequest, WebGitStatus } from "../../deployment/domain/web-git";
import { errorMessage } from "../../source-sites/components/error-message";
import * as ui from "../../../shared/ui";
import { useToast } from "../../../shared/ui/Toast";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { V2ActionRow } from "./V2ActionList";
import { WebGitDialog, type WebGitDialogMode } from "./WebGitDialog";

export type WebGitJob = BackgroundJob & { gitOperation?: string };
const activeStatuses = ["queued", "running", "paused"];
/** On page open the remote is checked again only when the last check is older than this. */
const fetchFreshMs = 2 * 60_000;

/**
 * Git state of the local Web checkout: its branch, whether it has the latest code and is the latest branch,
 * and actions to pull, commit and push, or switch branch. Every long step runs as a job on the Jobs page;
 * this row starts them and shows their status.
 */
export function WebGitRow({ locale, localhostOnline, jobs }: {
  locale: AppSettings["locale"];
  localhostOnline: boolean;
  jobs: BackgroundJobsSnapshot | null;
}) {
  const copy = (locale === "vi" ? vi : en).v2WebGit;
  const toast = useToast();
  const [status, setStatus] = useState<WebGitStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<WebGitDialogMode | null>(null);
  const [starting, setStarting] = useState(false);
  const gitJobs = (jobs?.jobs ?? []).filter((job) => job.kind === "web-git") as WebGitJob[];
  const changeJobs = gitJobs.filter((job) => job.gitOperation !== "summarize");
  const activeJob = changeJobs.find((job) => activeStatuses.includes(job.status));
  const lastJob = [...changeJobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const read = useCallback(async () => {
    try { setStatus(await window.getgo.getWebGitStatus()); setError(null); }
    catch (cause) { setError(errorMessage(cause)); }
  }, []);
  const start = useCallback(async (request: WebGitJobRequest, announce = true) => {
    setStarting(true);
    try {
      const job = await window.getgo.startWebGitJob(request);
      if (announce) toast.show({ title: copy.jobStarted, job: job.id });
      return true;
    } catch (cause) {
      toast.show({ title: copy.jobStartFailed, description: errorMessage(cause), variant: "error" });
      return false;
    } finally { setStarting(false); }
  }, [copy.jobStartFailed, copy.jobStarted, toast]);

  // Local reads are instant: they pick up commits and edits made outside Tools.
  useEffect(() => {
    void read();
    const timer = window.setInterval(() => void read(), 5_000);
    return () => window.clearInterval(timer);
  }, [read]);
  // Checks the remote on page open, unless a recent check is still fresh.
  const autoFetched = useRef(false);
  useEffect(() => {
    if (autoFetched.current || !jobs) return;
    autoFetched.current = true;
    const fresh = gitJobs.some((job) => job.gitOperation === "fetch"
      && (activeStatuses.includes(job.status) || Date.now() - Date.parse(job.finishedAt ?? job.createdAt) < fetchFreshMs));
    if (!fresh) void start({ operation: "fetch" }, false);
  }, [gitJobs, jobs, start]);
  // Rereads as soon as a git job finishes.
  const activeId = activeJob?.id;
  useEffect(() => { if (!activeId) void read(); }, [activeId, read]);

  const busy = Boolean(activeJob) || starting;
  // Checking origin (on open or from the refresh button) is quiet: the values stay, and only a spinner after the
  // title shows it is running. Progress is for the steps the person starts (pull, switch, commit and push).
  const checking = activeJob?.gitOperation === "fetch";
  const progressJob = checking ? undefined : activeJob;
  const title = <>{copy.title}{checking && <span className="mini-spinner v2-title-spinner" role="status" aria-label={copy.checking} />}</>;
  const refresh = <ui.Button variant="icon" icon={<RefreshCw />} disabled={busy}
    title={copy.refresh} aria-label={copy.refresh} onClick={() => void start({ operation: "fetch" }, false)} />;
  // Until the first read, the row keeps its ready layout (same facts, same refresh slot) with skeleton values.
  if (!status) return <V2ActionRow icon={<GitBranch />} tone="neutral" title={title} loading={!error} loadingLabel={copy.checking}
    description={<span className="v2-inline-error">{copy.loadFailed} {error}</span>}
    details={error ? [] : [copy.factPull, copy.factPush, copy.factUncommitted, copy.latestBranch, copy.lastCommit].map((label) => ({ label, value: null }))}
    actions={refresh} />;

  const upstream = status.upstream ?? "";
  const pending = status.ahead > 0 || status.changes.length > 0;
  const verdict = !status.branch ? copy.detached
    : !status.upstream ? copy.verdictNoUpstream
      : status.behind ? (pending ? copy.verdictPullThenPush : copy.verdictPull)
        : pending ? copy.verdictPush : copy.verdictSynced;
  const count = (template: string, value: number) => template.replace("{count}", String(value));
  const fact = (value: number, template: string, className: string) => value
    ? <span className={className}>{count(template, value)}</span> : <span className="v2-git-fact-none">{copy.none}</span>;
  const newest = status.newerBranches[0];
  const outdated = status.behind > 0 || Boolean(newest);
  const failed = lastJob?.status === "failed" ? lastJob : undefined;
  const clean = !outdated && !failed && !status.ahead && !status.changes.length && Boolean(status.upstream);
  const canPush = status.changes.length > 0 || (status.ahead > 0 && Boolean(status.branch));

  return <>
    <V2ActionRow icon={<GitBranch />} tone={outdated || failed ? "warning" : clean ? "success" : "primary"} active={Boolean(progressJob)} title={title}
      description={<>
        <strong>{status.branch ?? copy.detached}</strong> · <span className={status.behind ? "v2-inline-warning" : undefined}>{verdict.replace("{upstream}", upstream)}</span>
        {failed && <><br /><span className="v2-inline-error">{copy.jobFailedLine.replace("{job}", failed.name)} {failed.error}</span></>}
        {error && <><br /><span className="v2-inline-error">{error}</span></>}
      </>}
      details={[
        ...(status.upstream ? [{ label: copy.factPull, value: fact(status.behind, copy.pullCount, "v2-inline-warning") }] : []),
        ...(status.branch ? [{ label: copy.factPush, value: fact(status.ahead, copy.pushCount, "v2-git-fact-push") }] : []),
        { label: copy.factUncommitted, value: fact(status.changes.length, copy.uncommittedCount, "v2-git-fact-push") },
        { label: copy.latestBranch, value: newest
          ? <span className="v2-inline-warning">{copy.newerBranchValue.replace("{branch}", newest.name).replace("{author}", newest.author).replace("{time}", relativeTime(newest.committedAt, locale))}</span>
          : <span className="v2-git-fact-ok">{copy.thisIsLatest}</span> },
        ...(status.head ? [{ label: copy.lastCommit, value: <span title={status.head.subject}>{`${status.head.hash} · ${relativeTime(status.head.committedAt, locale)}`}</span> }] : []),
      ]}
      extra={progressJob ? <div className="v2-native-progress" role="status">
        <span>{progressJob.name} · {progressJob.progressLabel ?? copy.working}</span>
        <progress max={Math.max(progressJob.total, 1)} value={progressJob.completed} />
        <small>{progressJob.completed}/{Math.max(progressJob.total, 1)}</small>
      </div> : undefined}
      actions={<ui.ControlGroup>
        {status.behind > 0 && <ui.Button variant="solid" color="primary" icon={<ArrowDownToLine />} loading={activeJob?.gitOperation === "pull"} disabled={busy} onClick={() => setDialog("pull")}>{copy.pull}</ui.Button>}
        {newest && <ui.Button icon={<Shuffle />} loading={activeJob?.gitOperation === "switch"} disabled={busy} onClick={() => setDialog("switch")}>{copy.switch}</ui.Button>}
        {canPush && <ui.Button variant={status.behind ? "outline" : "solid"} icon={<GitCommitHorizontal />} loading={activeJob?.gitOperation === "commit"} disabled={busy} onClick={() => setDialog("commit")}>{status.changes.length ? copy.commitPush : copy.push}</ui.Button>}
        {refresh}
      </ui.ControlGroup>} />
    {dialog && <WebGitDialog copy={copy} mode={dialog} status={status} jobs={gitJobs} localhostOnline={localhostOnline}
      onClose={() => setDialog(null)}
      onStart={async (request) => { if (await start(request)) setDialog(null); }}
      onSummarize={() => void start({ operation: "summarize" }, false)} />}
  </>;
}
