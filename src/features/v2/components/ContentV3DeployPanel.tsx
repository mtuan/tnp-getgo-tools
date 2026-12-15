import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, FileText, Folder, LogIn, RefreshCw, Rocket, UploadCloud } from "lucide-react";
import type { AppSettings, BackgroundJobsSnapshot } from "../../../shared/domain/models";
import type { ContentV3DeployScope, ContentV3DeployState, ContentV3DeployTarget, ContentV3ItemStatus } from "../../content-v3-deploy/domain/content-v3-deploy";
import { deployLevel, deployTree, pendingCount, type DeployTreeRow } from "../../content-v3-deploy/domain/deploy-tree";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import { useToast } from "../../../shared/ui/Toast";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";

const statusTone: Record<ContentV3ItemStatus, ui.StatusBadgeTone> = { "in-sync": "success", changed: "warning", new: "info", "remote-only": "danger" };
const activeStatuses = ["queued", "running", "paused"];

function size(bytes: number) {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/**
 * Content V3 on one Firebase project, one folder level at a time like the Quizzes page: each folder shows the
 * status rolled up from everything below it, and opens on click. Deploy actions per quiz, per folder, or for
 * everything that differs. Status comes from the deploy state in git; Verify reads Firebase's deploy hashes.
 */
export function ContentV3DeployPanel({ locale, target, jobs, folderPath, onOpenFolder }: {
  locale: AppSettings["locale"]; target: ContentV3DeployTarget; jobs: BackgroundJobsSnapshot;
  /** Content path of the folder shown ("" for the top). */
  folderPath: string;
  onOpenFolder(path: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const toast = useToast();
  const [state, setState] = useState<ContentV3DeployState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const verify = useCallback(async () => {
    setVerifying(true);
    try { setState(await window.getgo.verifyContentV3Deploy(target)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setVerifying(false); }
  }, [target]);
  useEffect(() => {
    let active = true;
    setState(null); setError(null);
    // Status comes from the deploy state tracked in git, so it needs no Firebase reads. Verify is on demand.
    void window.getgo.getContentV3DeployState(target).then((next) => { if (active) setState(next); },
      (cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [target]);
  const deployJob = jobs.jobs.find((job) => job.kind === "publish" && job.target === target && job.route === `/v2/environments/${target}` && activeStatuses.includes(job.status));
  const [watchedJob, setWatchedJob] = useState<string | null>(null);
  // Refresh status when the deploy this page started finishes.
  useEffect(() => {
    if (deployJob) { setWatchedJob(deployJob.id); return; }
    if (!watchedJob) return;
    setWatchedJob(null);
    void window.getgo.getContentV3DeployState(target).then(setState, () => undefined);
  }, [deployJob, target, watchedJob]);
  const tree = useMemo(() => state ? deployTree(state) : [], [state]);
  const level = useMemo(() => deployLevel(tree, folderPath), [tree, folderPath]);
  if (!state) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.contentV3Loading} />;
  const folder = level?.folder?.row.kind === "folder" ? level.folder.row as Extract<DeployTreeRow, { kind: "folder" }> : null;
  const pending = folder ? folder.pending : pendingCount(state);
  const busy = Boolean(deployJob) || starting !== null;
  const authTarget = { environment: target, projectId: state.projectId };
  const signIn = () => auth.requireEnvironmentAuth(authTarget, async () => {
    setState(await window.getgo.getContentV3DeployState(target));
  });
  const deploy = (key: string, scope: ContentV3DeployScope, count: number) => {
    if (target === "production" && !window.confirm(copy.contentV3ProductionConfirm.replace("{count}", String(count)))) return;
    auth.requireEnvironmentAuth(authTarget, async () => {
      setStarting(key); setError(null);
      try {
        const job = await window.getgo.deployContentV3(target, scope);
        toast.show({ title: copy.contentV3DeployStarted, description: copy.contentV3DeployStartedDescription, job: job.id });
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setStarting(null); }
    });
  };
  const statusLabel = (status: ContentV3ItemStatus) => status === "in-sync" ? copy.contentV3StatusInSync
    : status === "changed" ? copy.contentV3StatusChanged : status === "new" ? copy.contentV3StatusNew : copy.contentV3StatusRemoteOnly;
  const columns: ui.DataColumn<DeployTreeRow>[] = [
    { key: "name", title: copy.contentV3Name, render: (row) => <span className="content-v3-identity">
      {row.kind === "folder" ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />}
      <span><strong>{row.title}</strong><small className="ui-table-secondary">{row.path || row.id}</small></span>
      {row.kind === "folder" && row.status !== "remote-only" && <ChevronRight aria-hidden="true" className="content-v3-open" />}
    </span> },
    { key: "contents", title: copy.contentV3Contents, width: 220, render: (row) => row.kind === "folder"
      ? copy.contentV3QuizCount.replace("{count}", String(row.quizCount))
      : <span>{copy.contentV3QuestionCount.replace("{count}", String(row.questionCount)).replace("{size}", size(row.contentBytes))}
        {row.missingAssets.length > 0 && <small className="ui-table-secondary">{copy.contentV3MissingAssets.replace("{count}", String(row.missingAssets.length))}</small>}</span> },
    { key: "status", title: copy.status, width: 230, render: (row) => <span className="content-v3-status">
      <ui.StatusBadge tone={statusTone[row.status]}>{statusLabel(row.status)}</ui.StatusBadge>
      {row.drift && <ui.StatusBadge tone="danger" title={copy.contentV3DriftHint}>{copy.contentV3Drift}</ui.StatusBadge>}
      {row.kind === "folder" && row.pending > (row.status === "in-sync" ? 0 : 1) && <small className="ui-table-secondary">{copy.contentV3FolderChanges.replace("{count}", String(row.pending))}</small>}
    </span> },
    { key: "action", title: "", width: 190, align: "right", render: (row) => {
      const key = `${row.kind}:${row.id}`;
      const count = row.kind === "folder" ? row.pending : 1;
      if (row.kind === "folder" ? count === 0 : row.status === "in-sync") return null;
      const scope: ContentV3DeployScope = row.kind === "folder" && row.status !== "remote-only"
        ? { kind: "folder", folderId: row.id }
        : { kind: "items", folderIds: row.kind === "folder" ? [row.id] : [], quizIds: row.kind === "quiz" ? [row.id] : [] };
      return <ui.Button icon={<UploadCloud />} loading={starting === key} disabled={busy} onClick={(event) => { event.stopPropagation(); deploy(key, scope, count); }}>
        {row.status === "remote-only" ? copy.removeFromFirebase : row.kind === "folder" ? copy.deployFolder : copy.deployQuiz}
      </ui.Button>;
    } },
  ];
  const account = state.signedInAs
    ? copy.contentV3SignedInAs.replace("{project}", state.projectId).replace("{email}", state.signedInAs)
    : copy.contentV3NotSignedIn.replace("{project}", state.projectId);
  const checked = state.verifiedAt ? copy.contentV3VerifiedAt.replace("{time}", relativeTime(state.verifiedAt, locale)) : copy.contentV3NeverVerified;
  const allScope: ContentV3DeployScope = folder ? { kind: "folder", folderId: folder.id } : { kind: "all-changes" };
  const panel = <ui.Panel className="content-v3-deploy" title={copy.contentV3Title}
    description={folder ? folder.path : copy.contentV3Description.replace("{project}", state.projectId)}
    meta={<ui.ControlGroup>
      {!state.signedInAs && <ui.Button icon={<LogIn />} onClick={signIn}>{copy.contentV3SignIn}</ui.Button>}
      <ui.Button icon={<RefreshCw />} loading={verifying} onClick={() => auth.requireEnvironmentAuth(authTarget, verify)}>{copy.verifyFirebase}</ui.Button>
      <ui.Button variant="solid" color="primary" icon={<Rocket />} loading={starting === "all" || Boolean(deployJob)} disabled={busy || pending === 0}
        onClick={() => deploy("all", allScope, pending)}>{(folder ? copy.deployFolderChanges : copy.deployAllChanges).replace("{count}", String(pending))}</ui.Button>
    </ui.ControlGroup>}>
    <ui.PanelBody className="content-v3-deploy-summary">
      <span>{account}</span><span>{checked}</span>
    </ui.PanelBody>
    {error && <ui.ErrorFrame message={error} />}
    {state.verifyError && <ui.ErrorFrame message={copy.contentV3VerifyFailed.replace("{error}", state.verifyError)} />}
    {!folder && state.problems.length > 0 && <ui.ErrorFrame message={`${copy.contentV3Problems}: ${state.problems.join(" · ")}`} />}
    {level
      ? <ui.DataTable rows={level.rows} columns={columns} ariaLabel={copy.contentV3Title} emptyText={copy.contentV3EmptyFolder}
        rowKey={(row) => `${row.kind}:${row.id}`} horizontalScroll
        onRowClick={(row) => { if (row.kind === "folder" && row.status !== "remote-only") onOpenFolder(row.path); }} />
      : <ui.ErrorFrame message={copy.contentV3FolderMissing.replace("{path}", folderPath)} />}
  </ui.Panel>;
  // Inside a folder the page header names the folder; the route map gives its parents (Firebase › Dev › …).
  return folderPath ? <>
    <ui.PageHeader title={folder?.title ?? folderPath.split("/").at(-1)} />
    {panel}
  </> : panel;
}
