import { CheckCircle2, CloudCog, ExternalLink, MonitorPlay, Play, RefreshCw, Rocket, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentComponentState, DeploymentStateSnapshot, LocalWebProtocol, LocalWebRuntimeSnapshot } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";

type DeployTarget = "development" | "production";
const activeStatuses = ["queued", "running", "paused"];

/**
 * Web development. Local testing is the everyday job, so the page is about one question: is the local
 * environment ready (localhost running, and the Dev backend it talks to deployed)? Deploying the Web app
 * itself to Dev or Production is a compact secondary section.
 */
export function V2WebDevelopmentPage({ locale }: { locale: AppSettings["locale"] }) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [runtime, setRuntime] = useState<LocalWebRuntimeSnapshot | null>(null);
  const [protocol, setProtocol] = useState<LocalWebProtocol>("https");
  const [runtimeBusy, setRuntimeBusy] = useState<"start" | "restart" | "stop" | null>(null);
  const [states, setStates] = useState<Partial<Record<DeployTarget, DeploymentStateSnapshot>>>({});
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [deployBusy, setDeployBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runtimeBusyRef = useRef(runtimeBusy);
  runtimeBusyRef.current = runtimeBusy;
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const [nextRuntime, development, production, nextJobs] = await Promise.all([
        window.getgo.getLocalWebRuntime("web"),
        window.getgo.getDeploymentState("development"),
        window.getgo.getDeploymentState("production"),
        window.getgo.getBackgroundJobs(),
      ]);
      if (!runtimeBusyRef.current) {
        setRuntime(nextRuntime);
        setProtocol(nextRuntime.protocol ?? "https");
      }
      setStates({ development, production });
      setJobs(nextJobs);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { loadingRef.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(timer);
  }, [load]);

  const controlRuntime = async (action: "start" | "restart" | "stop") => {
    setRuntimeBusy(action);
    setError(null);
    try {
      setRuntime(action === "start"
        ? await window.getgo.startLocalWebRuntime("web", "development", protocol)
        : action === "restart"
          ? await window.getgo.restartLocalWebRuntime("web", "development", protocol)
          : await window.getgo.stopLocalWebRuntime("web"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setRuntimeBusy(null); }
  };
  const startDeploy = (component: "web" | "firebase", target: DeployTarget) => {
    if (target === "production" && !window.confirm(copy.productionDeployConfirm.replace("{job}", copy.webJob))) return;
    auth.requireAuth(() => void (async () => {
      setDeployBusy(`${component}:${target}`); setError(null);
      try { setJobs(await window.getgo.startDeployment("deploy", component, target, "web")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setDeployBusy(null); }
    })());
  };

  if (!runtime || !jobs || !states.development || !states.production) {
    return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingLocal} />;
  }
  const deploying = (component: "web" | "firebase", target: DeployTarget) => deployBusy === `${component}:${target}`
    || jobs.jobs.some((job) => job.kind === "deploy" && job.component === component && job.target === target && activeStatuses.includes(job.status));
  const stateLabel = (state: DeploymentComponentState) => state.status === "up-to-date" ? copy.stateUpToDate
    : state.status === "changed" ? copy.stateChanged
      : state.status === "not-deployed" ? copy.stateNotDeployed
        : copy.stateBuildRequired;
  const online = runtime.status === "online";
  const runtimeLabel = runtime.status === "online" ? copy.online : runtime.status === "starting" ? copy.starting : runtime.status === "error" ? copy.runtimeError : copy.offline;
  const backend = states.development.rules;
  const backendDeploying = deploying("firebase", "development");
  // Firebase deploys share one CLI session and project state, so while any deploy runs, no other can start.
  const anyDeploying = deployBusy !== null || jobs.jobs.some((job) => job.kind === "deploy" && (job.component === "web" || job.component === "firebase") && activeStatuses.includes(job.status));
  // The latest Dev backend job explains what is happening: its progress while it runs, its error if it failed.
  const backendJob = jobs.jobs
    .filter((job) => job.kind === "deploy" && job.component === "firebase" && job.target === "development")
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
  const backendFailed = !backendDeploying && backendJob?.status === "failed" ? backendJob : undefined;
  // A Function codebase whose Secret Manager secrets are missing on Dev is skipped by every deploy, so its
  // changes stay "not deployed". Everything else is live; say which secrets are missing instead of redeploying.
  const backendDetails = backendJob?.status === "completed" ? (backendJob.report?.steps ?? []).flatMap((step) => step.details) : [];
  const missingSecrets = backendDetails.map((line) => /Missing Firebase Functions secrets in [^:]+:\s*(.+)$/.exec(line)?.[1]).find(Boolean);
  const skippedCodebases = backendDetails.map((line) => /^\s*(\S+)\s+⚠️\s+skipped \(missing secret\)/.exec(line)?.[1]).filter((name): name is string => Boolean(name));
  const onlySkippedChanged = Boolean(missingSecrets) && skippedCodebases.length > 0 && backend.status === "changed"
    && backend.items.filter((item) => item.changed).every((item) => item.id === "firebase-inputs" || skippedCodebases.some((codebase) => item.id.startsWith(`functions:${codebase}:`)));
  const backendReady = backend.status === "up-to-date" || onlySkippedChanged;
  const preparing = runtimeBusy === "start" || runtime.status === "starting" || backendDeploying;
  const ready = online && backendReady;
  // Deployed sites open in the localhost device preview (it frames them); without localhost, open the site itself.
  const sitePreviewUrl = (webUrl: string) => {
    if (!online) return webUrl;
    const preview = new URL("/__preview", runtime.url);
    preview.searchParams.set("target", new URL(webUrl).origin);
    return preview.href;
  };
  // One click makes the local environment ready: start localhost and deploy the Dev backend if either is missing.
  const prepare = () => {
    if (!online && !runtimeBusy) void controlRuntime("start");
    if (!backendReady && !anyDeploying) startDeploy("firebase", "development");
  };

  return <section className="v2-job-page v2-platform-page">
    <ui.PageHeader title="Web" actions={ready
      ? <span className="v2-ready-badge"><CheckCircle2 aria-hidden="true" />{copy.readyToTest}</span>
      : <ui.Button variant="solid" color="primary" icon={<Play />} loading={preparing} disabled={preparing || (online && anyDeploying)} onClick={prepare}>{copy.prepareLocal}</ui.Button>} />
    {error && <ui.ErrorFrame message={error} />}
    <h2 className="v2-section-title">{copy.stageLocal}</h2>
    <V2ActionList>
      <V2ActionRow icon={<MonitorPlay />} tone={online ? "success" : "primary"} title={copy.localhost}
        description={online ? <a href={runtime.url} onClick={(event) => { event.preventDefault(); void window.getgo.openExternal(runtime.url); }}>{runtime.url}</a> : runtimeLabel}
        actions={<ui.ControlGroup>
          {!online ? <>
            <ui.Select value={protocol} disabled={Boolean(runtimeBusy)} options={[{ value: "https", label: "HTTPS" }, { value: "http", label: "HTTP" }]} onValueChange={(value) => setProtocol(value as LocalWebProtocol)} />
            <ui.Button variant="solid" color="primary" icon={<Play />} loading={runtimeBusy === "start" || runtime.status === "starting"} onClick={() => void controlRuntime("start")}>{copy.startLocal}</ui.Button>
          </> : <>
            <ui.Button variant="solid" color="primary" icon={<MonitorPlay />} onClick={() => void window.getgo.openExternal(new URL("/__preview", runtime.url).href)}>{copy.openLocal}</ui.Button>
            <ui.Button icon={<RefreshCw />} loading={runtimeBusy === "restart"} onClick={() => void controlRuntime("restart")}>{copy.restartLocal}</ui.Button>
            <ui.Button color="danger" icon={<Square />} loading={runtimeBusy === "stop"} onClick={() => void controlRuntime("stop")}>{copy.stopLocal}</ui.Button>
          </>}
        </ui.ControlGroup>} />
      <V2ActionRow icon={<CloudCog />} tone={backendReady ? "success" : "warning"} active={backendDeploying} title={copy.devBackend}
        description={backendDeploying
          ? <>{backendJob?.progressLabel ?? copy.running} · {copy.devBackendDescription}</>
          : backendFailed
            ? <span className="v2-inline-error">{copy.deployFailed}: {backendFailed.error ?? backendFailed.progressLabel}</span>
            : onlySkippedChanged
              ? <span className="v2-inline-warning">{copy.functionsSkipped.replace("{codebases}", skippedCodebases.join(", ")).replace("{secrets}", missingSecrets!)}</span>
              : <>{stateLabel(backend)} · {copy.devBackendDescription}</>}
        extra={backendDeploying && backendJob ? <div className="v2-native-progress" role="status">
          <span>{backendJob.progressLabel ?? copy.running}</span>
          <progress max={Math.max(backendJob.total, 1)} value={backendJob.completed} />
          <small>{backendJob.completed}/{backendJob.total}</small>
        </div> : undefined}
        actions={backendReady
          ? <ui.Button icon={<ExternalLink />} onClick={() => void window.getgo.openExternal(states.development!.firebaseConsoleUrl)}>{copy.openConsole}</ui.Button>
          : <ui.Button variant="solid" color="primary" icon={<CloudCog />} loading={backendDeploying} disabled={anyDeploying} onClick={() => startDeploy("firebase", "development")}>{copy.deployToDev}</ui.Button>} />
    </V2ActionList>
    <h2 className="v2-section-title">{copy.deployWebTitle}</h2>
    <V2ActionList className="v2-compact-list">
      {(["development", "production"] as const).map((target) => {
        const snapshot = states[target]!;
        const busy = deploying("web", target);
        const production = target === "production";
        return <V2ActionRow key={target} icon={<Rocket />} tone={production ? "warning" : "primary"} active={busy}
          title={production ? copy.productionTarget : copy.devTarget}
          description={stateLabel(snapshot.web)}
          actions={<ui.ControlGroup>
            <ui.Button icon={<ExternalLink />} disabled={!snapshot.webUrl} title={online ? undefined : copy.previewNeedsLocal} onClick={() => void window.getgo.openExternal(sitePreviewUrl(snapshot.webUrl))}>{copy.openSite}</ui.Button>
            <ui.Button icon={<Rocket />} loading={busy} disabled={anyDeploying} onClick={() => startDeploy("web", target)}>{copy.deploy}</ui.Button>
          </ui.ControlGroup>} />;
      })}
    </V2ActionList>
  </section>;
}
