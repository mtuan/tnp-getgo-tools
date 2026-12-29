import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LogIn, RefreshCw, RefreshCcw, Trash2, UploadCloud } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot, RepositoryViewData } from "../../../shared/domain/models";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3DeployTarget } from "../../content-v3-deploy/domain/content-v3-deploy";
import { deployRowsByPath, deployTree, pendingCount, type DeployTreeRow } from "../../content-v3-deploy/domain/deploy-tree";
import { quizReady, quizReviewed } from "../../content-v3-deploy/domain/deploy-plan";
import { ContentV3QuizPreview } from "./ContentV3QuizPreview";
import { V3FolderContentsTable } from "../../topics/pages/quiz-manager/V3FolderContentsTable";
import type { V3FolderRow } from "../../topics/domain/v3-folder-rows";
import { v3TopicRelativePath } from "../../topics/domain/content-v3-folders";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import { useToast } from "../../../shared/ui/Toast";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { confirmDeploy, deployButtonColor } from "../domain/deploy-confirm";

const activeStatuses = ["queued", "running", "paused"];
export type DeployFormat = "v3" | "v2";
/**
 * How each format reads its status, verifies it, previews a synced quiz and starts its sync, and its tab on the
 * environment pages, with the few texts that name the target. Everything else on the page is shared: this map is the
 * only place the two formats differ (only V3 has hiding: V2 has no hidden flag).
 */
const formats = {
  v3: {
    tab: "quizzes", hiding: true,
    texts: { productionConfirm: "contentV3ProductionConfirm", syncConfirm: "contentV3SyncConfirm", about: null },
    state: (target: ContentV3DeployTarget) => window.getgo.getContentV3DeployState(target),
    verify: (target: ContentV3DeployTarget) => window.getgo.verifyContentV3Deploy(target),
    preview: (target: ContentV3DeployTarget, quizId: string) => window.getgo.previewContentV3Quiz(target, quizId),
    deploy: (target: ContentV3DeployTarget, scope: ContentV3DeployScope) => window.getgo.deployContentV3(target, scope),
  },
  v2: {
    tab: "quizzes-v2", hiding: false,
    texts: { productionConfirm: "contentV2FormatProductionConfirm", syncConfirm: "contentV2FormatSyncConfirm", about: "contentV2FormatAbout" },
    state: (target: ContentV3DeployTarget) => window.getgo.getV2FormatDeployState(target),
    verify: (target: ContentV3DeployTarget) => window.getgo.verifyV2Format(target),
    preview: (target: ContentV3DeployTarget, quizId: string) => window.getgo.previewV2FormatQuiz(target, quizId),
    deploy: (target: ContentV3DeployTarget, scope: ContentV3DeployScope) => window.getgo.deployV2Format(target, scope),
  },
} as const;
type SyncFilter = "needs-sync" | "synced" | "hidden" | "all";
/** The row filter, kept while moving between folders and tabs. It starts on what can be synced. */
let lastFilter: SyncFilter = "needs-sync";
/** Last loaded status and content per environment, so revisiting the tab or a folder shows at once and refreshes quietly. */
const cache = new Map<string, { state: ContentV3DeployState | null; content: RepositoryViewData | null }>();

/**
 * Content V3 on one Firebase project. The folders are the Quizzes page's own table, one level at a time, with a
 * Firebase status column (rolled up from everything below a folder) and a deploy action added to it. Status
 * comes from the deploy state in git; Verify reads Firebase's deploy hashes.
 */
export function ContentV3DeployPanel({ format = "v3", locale, target, jobs, folderPath, quizId, rootRoute, onNavigate, title, tabs }: {
  /**
   * Where Sync writes: Content V3 ("v3", the Bài thi V3 tab), or the old V2 collections in the V2 format ("v2", the
   * Bài thi V2 tab). Both show the same page; only the target, its status and its job differ. V2 has no Verify, no
   * hiding and no Firebase preview.
   */
  format?: DeployFormat;
  locale: AppSettings["locale"]; target: ContentV3DeployTarget; jobs: BackgroundJobsSnapshot;
  /** Content path of the folder shown ("" for the top), as the Quizzes page names it; folders open at <rootRoute>/<path>?tab=quizzes. */
  folderPath: string;
  /** A synced quiz of this folder to preview from Firebase (`&quiz=<id>`), or null for the folder table. */
  quizId: string | null;
  rootRoute: string;
  onNavigate(route: string): void;
  /** The page's title (the header names the folder inside one) and its tabs, shown in the page body above the panel. */
  title: string;
  tabs: ReactNode;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const { tab, hiding, texts, state: loadState, verify: verifyState, preview: loadPreview, deploy: startDeploy } = formats[format];
  const cacheKey = `${format}:${target}`;
  const auth = useAuth();
  const toast = useToast();
  const [state, setState] = useState<ContentV3DeployState | null>(() => cache.get(cacheKey)?.state ?? null);
  const [content, setContent] = useState<RepositoryViewData | null>(() => cache.get(cacheKey)?.content ?? null);
  useEffect(() => { cache.set(cacheKey, { state, content }); }, [cacheKey, state, content]);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [filter, setFilterState] = useState<SyncFilter>(lastFilter);
  const setFilter = (next: SyncFilter) => { lastFilter = next; setFilterState(next); };
  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const verify = useCallback(async () => {
    setVerifying(true);
    try { setState(await verifyState(target)); }
    catch (cause) { fail(cause); }
    finally { setVerifying(false); }
  }, [target, format]);
  useEffect(() => {
    let active = true;
    setState(cache.get(cacheKey)?.state ?? null); setContent(cache.get(cacheKey)?.content ?? null); setError(null);
    // Status comes from the deploy state tracked in git, so it needs no Firebase reads. Verify is on demand.
    void loadState(target).then((next) => { if (active) setState(next); }, (cause) => { if (active) fail(cause); });
    // The same local content the Quizzes page lists, for its folder table.
    void window.getgo.loadContentV2Route(undefined, "v3").then((data) => {
      if (active) setContent({ repositoryPath: data.repositoryPath, loadedAt: data.loadedAt, contests: [], quizzes: [], issues: data.content.issues, contentV2: data.content });
    }, (cause) => { if (active) fail(cause); });
    return () => { active = false; };
  }, [target]);
  // The folder overview carries topics only: a topic folder loads its own quizzes when it opens.
  const openTopic = content?.contentV2.topics.find((topic) => v3TopicRelativePath(topic.filePath) === folderPath);
  const openTopicMissing = Boolean(openTopic && openTopic.quizCount > 0
    && !content?.contentV2.quizzes.some((quiz) => quiz.topicId === openTopic.id));
  useEffect(() => {
    if (!openTopic || !openTopicMissing) return;
    let active = true;
    void window.getgo.loadContentV2Route(openTopic.id, "v3").then((data) => {
      if (!active) return;
      setContent((current) => current && { ...current, contentV2: { ...current.contentV2,
        topics: current.contentV2.topics.map((topic) => topic.id === openTopic.id ? data.content.topics[0] ?? topic : topic),
        quizzes: [...current.contentV2.quizzes.filter((quiz) => quiz.topicId !== openTopic.id), ...data.content.quizzes],
      } });
    }, (cause) => { if (active) fail(cause); });
    return () => { active = false; };
  }, [openTopic?.id, openTopicMissing]); // eslint-disable-line react-hooks/exhaustive-deps
  const deployJob = jobs.jobs.find((job) => job.kind === "publish" && job.target === target && job.route === `/v2/environments/${target}?tab=${tab}` && activeStatuses.includes(job.status));
  const [watchedJob, setWatchedJob] = useState<string | null>(null);
  // Refresh status when the deploy this page started finishes.
  useEffect(() => {
    if (deployJob) { setWatchedJob(deployJob.id); return; }
    if (!watchedJob) return;
    setWatchedJob(null);
    void loadState(target).then(setState, () => undefined);
  }, [deployJob, target, watchedJob]);
  const deployed = useMemo(() => state ? deployRowsByPath(deployTree(state)) : new Map<string, DeployTreeRow>(), [state]);
  const filterControl = <ui.SegmentedControl ariaLabel={copy.contentV3Filter} value={filter} onValueChange={(value) => setFilter(value as SyncFilter)} options={[
      { value: "needs-sync", label: copy.contentV3FilterNeedsSync }, { value: "synced", label: copy.contentV3FilterSynced },
      ...(hiding ? [{ value: "hidden", label: copy.contentV3FilterHidden }] : []), { value: "all", label: copy.contentV3FilterAll },
    ]} />;
  // While the deploy state or the folder loads, the page keeps its ready layout: header actions, tabs, the
  // filter and the folder table's columns, with skeletons where the values and buttons will go.
  if (!state || !content) return <>
    <ui.PageHeader title={folderPath ? folderPath.split("/").at(-1) : title}
      actions={<ui.ControlGroup><ui.Skeleton shape="control" width="9em" /><ui.Skeleton shape="control" width="11em" /></ui.ControlGroup>} />
    {tabs}
    {error && <ui.ErrorFrame message={error} />}
    {!quizId && filterControl}
    {!quizId && <V3FolderContentsTable locale={locale} snapshot={state ? content : null} currentPath={folderPath} rootRoute={rootRoute}
      onRouteChange={(next) => onNavigate(`${next}?tab=${tab}`)} hiddenColumns={["review"]} extraColumns={[
        { key: "firebase", title: copy.contentV3SyncColumn, width: 200, render: () => null },
        { key: "deploy", title: "", width: 96, align: "right", render: () => null },
      ]} />}
  </>;

  // The crumbs come from the route; this names its folders by their titles.
  const folderSegments = folderPath.split("/").filter(Boolean);
  const crumbLabels = Object.fromEntries(folderSegments.map((_, index) => {
    const path = folderSegments.slice(0, index + 1).join("/");
    return [`${rootRoute}/${path}`, deployed.get(`folder:${path}`)?.title ?? ""];
  }));
  const folderRoute = `${rootRoute}${folderPath ? `/${folderPath.split("/").map(encodeURIComponent).join("/")}` : ""}?tab=${tab}`;
  if (quizId) return <ContentV3QuizPreview locale={locale} target={target} projectId={state.projectId} quizId={quizId} tabs={tabs} crumbLabels={crumbLabels}
    load={loadPreview} hiding={hiding} knownTitle={state.quizzes.find((quiz) => quiz.id === quizId)?.title}
    onHiddenChange={(hidden) => setState((current) => current && { ...current, quizzes: current.quizzes.map((quiz) => quiz.id === quizId ? { ...quiz, hidden } : quiz) })} />;
  const deployRow = (row: V3FolderRow) => deployed.get(`${row.kind === "quiz" ? "quiz" : "folder"}:${row.path}`);
  const folder = folderPath ? deployed.get(`folder:${folderPath}`) : undefined;
  // Syncing a folder also writes its parent folders that differ, so they count too.
  const parentsToSync = (folderId: string) => {
    const byId = new Map(state.folders.map((item) => [item.id, item]));
    let count = 0;
    for (let current = byId.get(byId.get(folderId)?.parentId ?? ""); current; current = byId.get(current.parentId ?? "")) if (current.status !== "in-sync") count += 1;
    return count;
  };
  const pendingParts = folder?.kind === "folder" ? { folders: folder.pendingFolders + parentsToSync(folder.id), quizzes: folder.pendingQuizzes } : pendingCount(state);
  const pending = pendingParts.folders + pendingParts.quizzes;
  /** "1 folder + 42 quizzes", leaving out a kind with none. */
  const describe = ({ folders, quizzes }: { folders: number; quizzes: number }) => [
    folders ? (folders === 1 ? copy.contentV3OneFolder : copy.contentV3Folders).replace("{count}", String(folders)) : "",
    quizzes ? (quizzes === 1 ? copy.contentV3OneQuiz : copy.contentV3Quizzes).replace("{count}", String(quizzes)) : "",
  ].filter(Boolean).join(" + ");
  const remoteOnly = folderPath ? [] : [...state.folders, ...state.quizzes].filter((item) => item.status === "remote-only");
  const busy = Boolean(deployJob) || starting !== null;
  const authTarget = { environment: target, projectId: state.projectId };
  const signIn = () => auth.requireEnvironmentAuth(authTarget, async () => setState(await loadState(target)));
  const deploy = (key: string, scope: ContentV3DeployScope, count: number) => {
    if (!confirmDeploy(target, copy[texts.productionConfirm].replace("{count}", String(count)), copy[texts.syncConfirm].replace("{count}", String(count)))) return;
    auth.requireEnvironmentAuth(authTarget, async () => {
      setStarting(key); setError(null);
      try {
        const job = await startDeploy(target, scope);
        toast.show({ title: copy.contentV3DeployStarted, description: copy.contentV3DeployStartedDescription, job: job.id });
      } catch (cause) { fail(cause); }
      finally { setStarting(null); }
    });
  };
  /**
   * One question per row: does Sync have something to do here? Quizzes that are not fully reviewed are not
   * Sync's business, so they show no status (a deployed one being reviewed again counts as synced: Firebase keeps
   * its last reviewed version).
   */
  const rowStatus = (item: DeployTreeRow): [ui.StatusBadgeTone, string, string?] | null => {
    // Nothing fully reviewed below: Sync leaves it alone. Shown under "All" only, so every folder can be found.
    if (item.kind === "folder" && !item.managed) return ["neutral", copy.contentV3NotReviewed];
    if (item.kind === "folder") return item.pending > 0
      ? ["warning", copy.contentV3NeedsSync]
      : ["success", copy.contentV3Synced];
    if (item.status === "remote-only") return ["warning", copy.contentV3NeedsSync, copy.contentV3RemoteOnlyHint];
    // Fully reviewed, but the local build is missing images: fix them before it can sync.
    if (quizReviewed(item) && item.missingAssets.length) return ["danger", copy.contentV3MissingImages, item.missingAssets.join(", ")];
    if (item.status === "in-sync") return ["success", copy.contentV3Synced];
    if (!quizReady(item)) return item.status === "changed" ? ["success", copy.contentV3Synced, copy.contentV3StatusReviewingHint] : null;
    return item.change === "webp" ? ["warning", copy.contentV3NeedsSync, copy.contentV3WebpHint] : ["warning", copy.contentV3NeedsSync];
  };
  const columns: ui.DataColumn<V3FolderRow>[] = [
    { key: "firebase", title: copy.contentV3SyncColumn, width: 200, render: (row) => {
      const item = deployRow(row);
      const status = item && rowStatus(item);
      if (!item || !status) return "—";
      const [tone, label, hint] = status;
      // A short badge, then what a folder would sync on a plain line below it.
      const detail = item.kind !== "folder" ? ""
        : item.pending > 0 && item.managed ? describe({ folders: item.pendingFolders, quizzes: item.pendingQuizzes })
          : !item.managed ? copy.contentV3ReviewedOf.replace("{ready}", String(item.readyQuizzes)).replace("{total}", String(item.quizCount)) : "";
      return <span className="content-v3-status">
        <span className="content-v3-status-badges">
          <ui.StatusBadge tone={tone} title={hint}>{label}</ui.StatusBadge>
          {item.hidden && <ui.StatusBadge tone="neutral" title={copy.contentV3HiddenHint}>{copy.contentV3StatusHidden}</ui.StatusBadge>}
          {item.drift && <ui.StatusBadge tone="danger" title={copy.contentV3DriftHint}>{copy.contentV3Drift}</ui.StatusBadge>}
        </span>
        {detail && <small className="ui-table-secondary">{detail}</small>}
      </span>;
    } },
    { key: "deploy", title: "", width: 96, align: "right", render: (row) => {
      const item = deployRow(row);
      if (!item || !state.signedInAs || item.status === "remote-only") return null;
      const count = item.kind === "folder" ? item.pending + parentsToSync(item.id) : 1;
      const canSync = item.kind === "folder" ? item.managed && item.pending > 0 : item.status !== "in-sync" && quizReady(item);
      const key = `${item.kind}:${item.id}`;
      const scope: ContentV3DeployScope = item.kind === "folder" ? { kind: "folder", folderId: item.id } : { kind: "items", folderIds: [], quizIds: [item.id] };
      const label = item.kind === "folder"
        ? copy.contentV3SyncFolderCount.replace("{count}", describe({ folders: item.pendingFolders + parentsToSync(item.id), quizzes: item.pendingQuizzes }))
        : copy.contentV3SyncQuiz;
      // Small icon buttons with tooltips, so the column stays narrow and nothing is clipped.
      return <ui.ControlGroup className="content-v3-row-actions">
        {canSync && <ui.Button icon={<UploadCloud />} aria-label={label} title={label} loading={starting === key} disabled={busy}
          onClick={(event) => { event.stopPropagation(); deploy(key, scope, count); }} />}
      </ui.ControlGroup>;
    } },
  ];
  const checked = state.verifiedAt ? copy.contentV3VerifiedAt.replace("{time}", relativeTime(state.verifiedAt, locale)) : copy.contentV3NeverVerified;
  const drifted = [...state.folders, ...state.quizzes].filter((item) => item.drift).length;
  const header = <ui.PageHeader title={folderPath ? folder?.title ?? folderPath.split("/").at(-1) : title} crumbLabels={crumbLabels} actions={!state.signedInAs
    // Nothing on Firebase can be checked or deployed until sign-in is resolved (banner below), so only its status shows.
    ? <ui.StatusBadge tone="warning">{copy.contentV3NotSignedInStatus}</ui.StatusBadge>
    : <ui.ControlGroup>
    {<ui.Button icon={<RefreshCw />} loading={verifying} title={state.signedInAs ? `${checked} · ${state.signedInAs}` : checked} onClick={() => auth.requireEnvironmentAuth(authTarget, verify)}>{copy.verifyFirebase}</ui.Button>}
    <ui.Button variant="solid" color={deployButtonColor(target)} icon={<RefreshCcw />} loading={starting === "all" || Boolean(deployJob)} disabled={busy || pending === 0}
      onClick={() => deploy("all", folder ? { kind: "folder", folderId: folder.id } : { kind: "all-changes" }, pending)}>
      {pending ? (folder ? copy.contentV3SyncFolderCount : copy.contentV3SyncCount).replace("{count}", describe(pendingParts)) : copy.contentV3SyncNothing}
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
    {texts.about && <ui.Banner tone="info">{copy[texts.about]}</ui.Banner>}
    {drifted > 0 && <ui.Banner tone="warning">{copy.contentV3DriftBanner.replace("{count}", String(drifted))}</ui.Banner>}
    {deployJob?.status === "paused" && <ui.Banner tone="warning" action={<ui.ControlGroup>
      <ui.Button onClick={() => onNavigate(`/v2/jobs/${encodeURIComponent(deployJob.id)}`)}>{copy.contentV3OpenJob}</ui.Button>
      <ui.Button color="danger" onClick={() => void window.getgo.cancelBackgroundJob(deployJob.id)}>{copy.contentV3StopSync}</ui.Button>
      <ui.Button variant="solid" color="primary" onClick={() => void window.getgo.resumeBackgroundJob(deployJob.id)}>{copy.contentV3ContinueSync}</ui.Button>
    </ui.ControlGroup>}>{deployJob.progressLabel}</ui.Banner>}
    {error && <ui.ErrorFrame message={error} />}
    {state.verifyError && <ui.ErrorFrame message={copy.contentV3VerifyFailed.replace("{error}", state.verifyError)} />}
    {!folderPath && state.problems.length > 0 && <ui.ErrorFrame message={`${copy.contentV3Problems}: ${state.problems.join(" · ")}`} />}
    {remoteOnly.length > 0 && <ui.Banner tone="warning" action={state.signedInAs && <ui.Button icon={<Trash2 />} loading={starting === "remote-only"} disabled={busy} onClick={() => deploy("remote-only", {
        kind: "items",
        folderIds: remoteOnly.filter((item) => item.kind === "folder").map((item) => item.id),
        quizIds: remoteOnly.filter((item) => item.kind === "quiz").map((item) => item.id),
      }, remoteOnly.length)}>{copy.removeFromFirebase}</ui.Button>}>
      {copy.contentV3RemoteOnlySummary.replace("{count}", String(remoteOnly.length))}</ui.Banner>}
    {(() => {
      const blocked = state.quizzes.filter((quiz) => quizReviewed(quiz) && quiz.missingAssets.length);
      return blocked.length > 0 && <ui.Banner tone="warning">{copy.contentV3MissingImagesBanner.replace("{count}", String(blocked.length))
        .replace("{list}", blocked.map((quiz) => `${quiz.path || quiz.id} (${quiz.missingAssets.join(", ")})`).join("; "))}</ui.Banner>;
    })()}
    {filterControl}
    <V3FolderContentsTable locale={locale} snapshot={content} currentPath={folderPath} rootRoute={rootRoute}
      onRouteChange={(next) => onNavigate(`${next}?tab=${tab}`)} extraColumns={columns}
      hiddenColumns={["review"]}
      onOpenQuizRow={(row) => {
        // A synced quiz opens its preview from Firebase; one never synced has nothing there to show.
        const item = deployRow(row);
        if (item?.kind === "quiz" && item.status !== "new" && item.status !== "remote-only") onNavigate(`${folderRoute}&quiz=${encodeURIComponent(item.id)}`);
      }}
      rowFilter={(row) => {
        // "All" lists every folder; the other filters only what Sync manages (fully reviewed or deployed).
        const item = deployRow(row);
        const status = item && rowStatus(item);
        if (!item || !status) return false;
        if (filter === "all") return true;
        if (item.kind === "folder" && !item.managed) return false;
        if (filter === "hidden") return item.hidden;
        return (status[0] === "success") === (filter === "synced");
      }}
      emptyText={filter === "needs-sync" ? copy.contentV3FilterNothingToSync : copy.contentV3FilterEmpty} />
  </>;
}
