import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LogIn, RefreshCw, Rocket, Trash2, UploadCloud } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot, RepositoryViewData } from "../../../shared/domain/models";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3DeployTarget, ContentV3ItemStatus } from "../../content-v3-deploy/domain/content-v3-deploy";
import { deployRowsByPath, deployTree, pendingCount, type DeployTreeRow } from "../../content-v3-deploy/domain/deploy-tree";
import { quizReady } from "../../content-v3-deploy/domain/deploy-plan";
import { V3FolderContentsTable } from "../../topics/pages/quiz-manager/V3FolderContentsTable";
import type { V3FolderRow } from "../../topics/domain/v3-folder-rows";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import { useToast } from "../../../shared/ui/Toast";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";

const statusTone: Record<ContentV3ItemStatus, ui.StatusBadgeTone> = { "in-sync": "success", changed: "warning", new: "info", "remote-only": "danger" };
const activeStatuses = ["queued", "running", "paused"];
/** Last loaded status and content per environment, so revisiting the tab or a folder shows at once and refreshes quietly. */
const cache = new Map<ContentV3DeployTarget, { state: ContentV3DeployState | null; content: RepositoryViewData | null }>();

/**
 * Content V3 on one Firebase project. The folders are the Quizzes page's own table, one level at a time, with a
 * Firebase status column (rolled up from everything below a folder) and a deploy action added to it. Status
 * comes from the deploy state in git; Verify reads Firebase's deploy hashes.
 */
export function ContentV3DeployPanel({ locale, target, jobs, folderPath, rootRoute, onNavigate, title, tabs }: {
  locale: AppSettings["locale"]; target: ContentV3DeployTarget; jobs: BackgroundJobsSnapshot;
  /** Content path of the folder shown ("" for the top), as the Quizzes page names it; folders open at <rootRoute>/<path>?tab=quizzes. */
  folderPath: string;
  rootRoute: string;
  onNavigate(route: string): void;
  /** The page's title (the header names the folder inside one) and its tabs, shown in the page body above the panel. */
  title: string;
  tabs: ReactNode;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const toast = useToast();
  const [state, setState] = useState<ContentV3DeployState | null>(() => cache.get(target)?.state ?? null);
  const [content, setContent] = useState<RepositoryViewData | null>(() => cache.get(target)?.content ?? null);
  useEffect(() => { cache.set(target, { state, content }); }, [target, state, content]);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const verify = useCallback(async () => {
    setVerifying(true);
    try { setState(await window.getgo.verifyContentV3Deploy(target)); }
    catch (cause) { fail(cause); }
    finally { setVerifying(false); }
  }, [target]);
  useEffect(() => {
    let active = true;
    setState(cache.get(target)?.state ?? null); setContent(cache.get(target)?.content ?? null); setError(null);
    // Status comes from the deploy state tracked in git, so it needs no Firebase reads. Verify is on demand.
    void window.getgo.getContentV3DeployState(target).then((next) => { if (active) setState(next); }, (cause) => { if (active) fail(cause); });
    // The same local content the Quizzes page lists, for its folder table.
    void window.getgo.loadContentV2Route(undefined, "v3").then((data) => {
      if (active) setContent({ repositoryPath: data.repositoryPath, loadedAt: data.loadedAt, contests: [], quizzes: [], issues: data.content.issues, contentV2: data.content });
    }, (cause) => { if (active) fail(cause); });
    return () => { active = false; };
  }, [target]);
  const deployJob = jobs.jobs.find((job) => job.kind === "publish" && job.target === target && job.route?.startsWith(`/v2/environments/${target}`) && activeStatuses.includes(job.status));
  const [watchedJob, setWatchedJob] = useState<string | null>(null);
  // Refresh status when the deploy this page started finishes.
  useEffect(() => {
    if (deployJob) { setWatchedJob(deployJob.id); return; }
    if (!watchedJob) return;
    setWatchedJob(null);
    void window.getgo.getContentV3DeployState(target).then(setState, () => undefined);
  }, [deployJob, target, watchedJob]);
  const deployed = useMemo(() => state ? deployRowsByPath(deployTree(state)) : new Map<string, DeployTreeRow>(), [state]);
  if (!state || !content) return <>
    <ui.PageHeader title={folderPath ? folderPath.split("/").at(-1) : title} />
    {tabs}
    {error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.contentV3Loading} />}
  </>;

  const deployRow = (row: V3FolderRow) => deployed.get(`${row.kind === "quiz" ? "quiz" : "folder"}:${row.path}`);
  const folder = folderPath ? deployed.get(`folder:${folderPath}`) : undefined;
  const pending = folder?.kind === "folder" ? folder.pending : pendingCount(state);
  const remoteOnly = folderPath ? [] : [...state.folders, ...state.quizzes].filter((item) => item.status === "remote-only");
  const busy = Boolean(deployJob) || starting !== null;
  const authTarget = { environment: target, projectId: state.projectId };
  const signIn = () => auth.requireEnvironmentAuth(authTarget, async () => setState(await window.getgo.getContentV3DeployState(target)));
  const deploy = (key: string, scope: ContentV3DeployScope, count: number) => {
    if (target === "production" && !window.confirm(copy.contentV3ProductionConfirm.replace("{count}", String(count)))) return;
    auth.requireEnvironmentAuth(authTarget, async () => {
      setStarting(key); setError(null);
      try {
        const job = await window.getgo.deployContentV3(target, scope);
        toast.show({ title: copy.contentV3DeployStarted, description: copy.contentV3DeployStartedDescription, job: job.id });
      } catch (cause) { fail(cause); }
      finally { setStarting(null); }
    });
  };
  const statusLabel = (status: ContentV3ItemStatus) => status === "in-sync" ? copy.contentV3StatusInSync
    : status === "changed" ? copy.contentV3StatusChanged : status === "new" ? copy.contentV3StatusNew : copy.contentV3StatusRemoteOnly;
  const columns: ui.DataColumn<V3FolderRow>[] = [
    { key: "firebase", title: copy.status, width: 210, render: (row) => {
      const item = deployRow(row);
      if (!item) return "—";
      return <span className="content-v3-status">
        <ui.StatusBadge tone={statusTone[item.status]}>{statusLabel(item.status)}</ui.StatusBadge>
        {item.drift && <ui.StatusBadge tone="danger" title={copy.contentV3DriftHint}>{copy.contentV3Drift}</ui.StatusBadge>}
        {item.kind === "quiz" && item.status !== "in-sync" && item.status !== "remote-only" && !quizReady(item) && <ui.StatusBadge tone="neutral" title={copy.contentV3NotReviewedHint}>
          {copy.contentV3NotReviewed.replace("{reviewed}", String(item.reviewedCount)).replace("{total}", String(item.questionCount))}</ui.StatusBadge>}
        {item.kind === "folder" && item.pending > (item.status === "in-sync" ? 0 : 1) && <small className="ui-table-secondary">{copy.contentV3FolderChanges.replace("{count}", String(item.pending))}</small>}
      </span>;
    } },
    { key: "deploy", title: "", width: 150, align: "right", render: (row) => {
      const item = deployRow(row);
      if (!item || !state.signedInAs) return null;
      const count = item.kind === "folder" ? item.pending : 1;
      if (item.kind === "folder" ? count === 0 : item.status === "in-sync") return null;
      const key = `${item.kind}:${item.id}`;
      const scope: ContentV3DeployScope = item.kind === "folder" ? { kind: "folder", folderId: item.id } : { kind: "items", folderIds: [], quizIds: [item.id] };
      // A quiz that is not fully reviewed only goes out when deployed by itself, after a confirmation.
      const unreviewed = item.kind === "quiz" && item.status !== "remote-only" && !quizReady(item);
      return <ui.Button icon={<UploadCloud />} loading={starting === key} disabled={busy} onClick={(event) => {
        event.stopPropagation();
        if (unreviewed && !window.confirm(copy.contentV3DeployUnreviewedConfirm.replace("{reviewed}", String(item.reviewedCount)).replace("{total}", String(item.questionCount)))) return;
        deploy(key, scope, count);
      }}>
        {item.kind === "folder" ? copy.deployFolder : unreviewed ? copy.contentV3DeployAnyway : copy.deployQuiz}
      </ui.Button>;
    } },
  ];
  const checked = state.verifiedAt ? copy.contentV3VerifiedAt.replace("{time}", relativeTime(state.verifiedAt, locale)) : copy.contentV3NeverVerified;
  const drifted = [...state.folders, ...state.quizzes].filter((item) => item.drift).length;
  const skipped = state.quizzes.filter((quiz) => quiz.status !== "in-sync" && quiz.status !== "remote-only" && !quizReady(quiz)
    && (!folderPath || quiz.path.replace(/^topics\//, "").startsWith(`${folderPath}/`))).length;
  const header = <ui.PageHeader title={folderPath ? folder?.title ?? folderPath.split("/").at(-1) : title} actions={!state.signedInAs
    // Nothing on Firebase can be checked or deployed until sign-in is resolved (banner below), so only its status shows.
    ? <ui.StatusBadge tone="warning">{copy.contentV3NotSignedInStatus}</ui.StatusBadge>
    : <ui.ControlGroup>
    <ui.Button icon={<RefreshCw />} loading={verifying} title={state.signedInAs ? `${checked} · ${state.signedInAs}` : checked} onClick={() => auth.requireEnvironmentAuth(authTarget, verify)}>{copy.verifyFirebase}</ui.Button>
    <ui.Button variant="solid" color="primary" icon={<Rocket />} loading={starting === "all" || Boolean(deployJob)} disabled={busy || pending === 0}
      onClick={() => deploy("all", folder ? { kind: "folder", folderId: folder.id } : { kind: "all-changes" }, pending)}>
      {(folder ? copy.deployFolderChanges : copy.deployAllChanges).replace("{count}", String(pending))}
    </ui.Button>
  </ui.ControlGroup>} />;
  // The folder table is the page: header actions above, tabs, banners only for what needs attention (with their
  // one-time fix), then the Quizzes page's own table.
  // Inside a folder the header names the folder; the route map gives its parents (Firebase › Dev › …).
  return <>
    {header}
    {tabs}
    {!state.signedInAs && <ui.Banner tone="warning" action={<ui.Button icon={<LogIn />} onClick={signIn}>{copy.contentV3SignIn}</ui.Button>}>
      {copy.contentV3NotSignedInBanner.replace("{project}", state.projectId)}</ui.Banner>}
    {state.signedInAs && !state.verifiedAt && !state.verifyError && <ui.Banner tone="info">{copy.contentV3NeverVerifiedBanner}</ui.Banner>}
    {drifted > 0 && <ui.Banner tone="warning">{copy.contentV3DriftBanner.replace("{count}", String(drifted))}</ui.Banner>}
    {skipped > 0 && <ui.Banner tone="info">{copy.contentV3SkippedBanner.replace("{count}", String(skipped))}</ui.Banner>}
    {error && <ui.ErrorFrame message={error} />}
    {state.verifyError && <ui.ErrorFrame message={copy.contentV3VerifyFailed.replace("{error}", state.verifyError)} />}
    {!folderPath && state.problems.length > 0 && <ui.ErrorFrame message={`${copy.contentV3Problems}: ${state.problems.join(" · ")}`} />}
    {remoteOnly.length > 0 && <ui.Banner tone="warning" action={state.signedInAs && <ui.Button icon={<Trash2 />} loading={starting === "remote-only"} disabled={busy} onClick={() => deploy("remote-only", {
        kind: "items",
        folderIds: remoteOnly.filter((item) => item.kind === "folder").map((item) => item.id),
        quizIds: remoteOnly.filter((item) => item.kind === "quiz").map((item) => item.id),
      }, remoteOnly.length)}>{copy.removeFromFirebase}</ui.Button>}>
      {copy.contentV3RemoteOnlySummary.replace("{count}", String(remoteOnly.length))}</ui.Banner>}
    <V3FolderContentsTable locale={locale} snapshot={content} currentPath={folderPath} rootRoute={rootRoute}
      onRouteChange={(next) => onNavigate(`${next}?tab=quizzes`)} extraColumns={columns} />
  </>;
}
