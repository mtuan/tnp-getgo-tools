import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LogIn, RefreshCcw, UploadCloud } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import type { V2FormatDeployState, V2FormatTarget, V2FormatTopicRow } from "../../content-v2-format-deploy/domain/v2-format-deploy";
import { relativeTime } from "../../../shared/domain/relative-time";
import { useAuth } from "../../authentication/components/AuthContext";
import { useToast } from "../../../shared/ui/Toast";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const activeStatuses = ["queued", "running", "paused"];
type SyncFilter = "needs-sync" | "synced" | "all";
/** The row filter, kept while moving between tabs. It starts on every V3 topic, with why one is not sent. */
let lastFilter: SyncFilter = "all";
/** Last loaded status per environment, so coming back to the tab shows it at once and refreshes quietly. */
const cache = new Map<V2FormatTarget, V2FormatDeployState>();

/**
 * Bài thi V2: Content V3 topics sent to Firebase in the old V2 data format (getgo-content-v2 catalog, quizzes,
 * questions, marketplace), for the web and app versions that read V2 data. One row per topic, as V2 has no folders.
 * Status comes from the V2 sync state in git, so the page never reads Firebase.
 */
export function ContentV2FormatDeployPanel({ locale, target, jobs, title, tabs, onNavigate }: {
  locale: AppSettings["locale"];
  target: V2FormatTarget;
  jobs: BackgroundJobsSnapshot;
  title: string;
  tabs: ReactNode;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const toast = useToast();
  const [state, setState] = useState<V2FormatDeployState | null>(() => cache.get(target) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [filter, setFilterState] = useState<SyncFilter>(lastFilter);
  const setFilter = (next: SyncFilter) => { lastFilter = next; setFilterState(next); };
  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const load = useCallback(() => window.getgo.getV2FormatDeployState(target).then((next) => { cache.set(target, next); setState(next); }, fail), [target]);
  useEffect(() => { setState(cache.get(target) ?? null); setError(null); void load(); }, [load, target]);
  const job = jobs.jobs.find((item) => item.kind === "publish" && item.route === `/v2/environments/${target}?tab=quizzes-v2` && activeStatuses.includes(item.status));
  const [watchedJob, setWatchedJob] = useState<string | null>(null);
  // Refresh status when a sync finishes.
  useEffect(() => {
    if (job) { setWatchedJob(job.id); return; }
    if (!watchedJob) return;
    setWatchedJob(null);
    void load();
  }, [job, load, watchedJob]);

  const filterControl = <ui.SegmentedControl ariaLabel={copy.contentV3Filter} value={filter} onValueChange={(value) => setFilter(value as SyncFilter)} options={[
    { value: "needs-sync", label: copy.contentV3FilterNeedsSync }, { value: "synced", label: copy.contentV3FilterSynced },
    { value: "all", label: copy.contentV3FilterAll },
  ]} />;
  if (!state) return <>
    <ui.PageHeader title={title} actions={<ui.Skeleton shape="control" width="11em" />} />
    {tabs}
    {error ? <ui.ErrorFrame message={error} /> : <>
      {filterControl}
      <ui.DataTable rows={[]} columns={[]} rowKey={() => ""} ariaLabel={copy.environmentTabQuizzesV2} loading loadingLabel={copy.contentV3Loading} />
    </>}
  </>;

  const pending = state.topics.filter((topic) => topic.status === "needs-sync");
  const busy = Boolean(job) || starting !== null;
  const authTarget = { environment: target, projectId: state.projectId };
  const signIn = () => auth.requireEnvironmentAuth(authTarget, load);
  const sync = (key: string, topicIds: string[] | null, count: number) => {
    if (target === "production" && !window.confirm(copy.contentV2FormatProductionConfirm.replace("{count}", String(count)))) return;
    auth.requireEnvironmentAuth(authTarget, async () => {
      setStarting(key); setError(null);
      try {
        const started = await window.getgo.deployV2Format(target, topicIds);
        toast.show({ title: copy.contentV2FormatSyncStarted, description: copy.contentV2FormatSyncStartedDescription, job: started.id });
      } catch (cause) { fail(cause); }
      finally { setStarting(null); }
    });
  };
  const statusOf = (row: V2FormatTopicRow): [ui.StatusBadgeTone, string] | null => {
    if (row.status === "needs-sync") return ["warning", copy.contentV3NeedsSync];
    if (row.status === "synced") return ["success", copy.contentV3Synced];
    if (row.status === "unlisted") return ["neutral", copy.contentV2FormatUnlisted];
    return ["neutral", copy.contentV2FormatNotReady];
  };
  const detail = (row: V2FormatTopicRow) => row.status !== "needs-sync" ? ""
    : [row.pendingQuizzes ? (row.pendingQuizzes === 1 ? copy.contentV3OneQuiz : copy.contentV3Quizzes).replace("{count}", String(row.pendingQuizzes)) : "",
      row.topicChanged ? copy.contentV2FormatTopicInfo : ""].filter(Boolean).join(" + ");
  const columns: ui.DataColumn<V2FormatTopicRow>[] = [
    { key: "topic", title: copy.contentV3Name, render: (row) => <span className="content-v3-status">
      <strong>{row.title}</strong>
      <small className="ui-table-secondary">{row.folder ? `${row.folder} · ${row.id}` : row.id}</small>
    </span>, sortValue: (row) => `${row.folder}/${row.title}` },
    { key: "quizzes", title: copy.contentV2FormatReadyQuizzes, width: 150, align: "right",
      render: (row) => copy.contentV2FormatReadyCount.replace("{ready}", String(row.readyQuizzes)).replace("{total}", String(row.totalQuizzes)),
      sortValue: (row) => row.readyQuizzes },
    { key: "firebase", title: copy.contentV3SyncColumn, width: 220, render: (row) => {
      const status = statusOf(row);
      if (!status) return "—";
      const lines = [detail(row), row.deployedAt ? copy.contentV2FormatLastSync.replace("{time}", relativeTime(row.deployedAt, locale)).replace("{computer}", row.deployedFrom ?? "") : ""].filter(Boolean);
      return <span className="content-v3-status">
        <span className="content-v3-status-badges">
          <ui.StatusBadge tone={status[0]} title={row.status === "unlisted" ? copy.contentV2FormatUnlistedHint : row.status === "not-ready" ? copy.contentV2FormatNotReadyHint : undefined}>{status[1]}</ui.StatusBadge>
          {row.replacesV2Topic && !row.deployedAt && <ui.StatusBadge tone="neutral" title={copy.contentV2FormatReplacesHint}>{copy.contentV2FormatReplaces}</ui.StatusBadge>}
        </span>
        {lines.map((line) => <small key={line} className="ui-table-secondary">{line}</small>)}
      </span>;
    }, sortValue: (row) => row.status },
    { key: "sync", title: "", width: 64, align: "right", render: (row) => {
      if (!state.signedInAs || row.status !== "needs-sync") return null;
      const label = copy.contentV2FormatSyncTopic;
      return <ui.ControlGroup className="content-v3-row-actions">
        <ui.Button icon={<UploadCloud />} aria-label={label} title={label} loading={starting === row.id} disabled={busy}
          onClick={(event) => { event.stopPropagation(); sync(row.id, [row.id], 1); }} />
      </ui.ControlGroup>;
    } },
  ];
  const rows = state.topics.filter((row) => (filter === "all" || (filter === "needs-sync" ? row.status === "needs-sync" : row.status === "synced")));
  return <>
    <ui.PageHeader title={title} actions={!state.signedInAs
      ? <ui.StatusBadge tone="warning">{copy.contentV3NotSignedInStatus}</ui.StatusBadge>
      : <ui.Button variant="solid" color="primary" icon={<RefreshCcw />} loading={starting === "all" || Boolean(job)} disabled={busy || !pending.length}
        title={state.signedInAs} onClick={() => sync("all", null, pending.length)}>
        {pending.length ? copy.contentV2FormatSyncCount.replace("{count}", String(pending.length)) : copy.contentV3SyncNothing}
      </ui.Button>} />
    {tabs}
    {!state.signedInAs && <ui.Banner tone="warning" action={<ui.Button icon={<LogIn />} onClick={signIn}>{copy.contentV3SignIn}</ui.Button>}>
      {copy.contentV3NotSignedInBanner.replace("{project}", state.projectId)}</ui.Banner>}
    {job?.status === "paused" && <ui.Banner tone="warning" action={<ui.Button onClick={() => onNavigate(`/v2/jobs/${encodeURIComponent(job.id)}`)}>{copy.contentV3OpenJob}</ui.Button>}>
      {job.progressLabel}</ui.Banner>}
    {error && <ui.ErrorFrame message={error} />}
    <ui.Banner tone="info">{copy.contentV2FormatAbout}</ui.Banner>
    {filterControl}
    <ui.DataTable rows={rows} columns={columns} rowKey={(row) => row.id} ariaLabel={copy.environmentTabQuizzesV2}
      defaultSort={{ key: "topic" }} emptyText={filter === "needs-sync" ? copy.contentV3FilterNothingToSync : copy.contentV3FilterEmpty} />
  </>;
}
