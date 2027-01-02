import { CheckCircle2, CloudCog, ExternalLink, MonitorPlay, Play, RefreshCw, Rocket, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentComponentState, DeploymentStateSnapshot, LocalWebProtocol, LocalWebRuntimeSnapshot } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";
import { WebGitRow } from "../components/WebGitRow";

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
  const [productionRuntime, setProductionRuntime] = useState<LocalWebRuntimeSnapshot | null>(null);
  const [productionBusy, setProductionBusy] = useState<"start" | "restart" | "stop" | null>(null);
  const [protocol, setProtocol] = useState<LocalWebProtocol>("https");
  const [runtimeBusy, setRuntimeBusy] = useState<"start" | "restart" | "stop" | null>(null);
  const [states, setStates] = useState<Partial<Record<DeployTarget, DeploymentStateSnapshot>>>({});
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [deployBusy, setDeployBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runtimeBusyRef = useRef(runtimeBusy);
  runtimeBusyRef.current = runtimeBusy;
  const productionBusyRef = useRef(productionBusy);
  productionBusyRef.current = productionBusy;
  const loadingRef = useRef(false);
  const statesLoadingRef = useRef(false);

  // Runtime and jobs are cheap reads, so they refresh every 2 seconds and the page shows as soon as they arrive.
  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const [nextRuntime, nextProductionRuntime, nextJobs] = await Promise.all([
        window.getgo.getLocalWebRuntime("web"),
        window.getgo.getLocalWebRuntime("web-production"),
        window.getgo.getBackgroundJobs(),
      ]);
      if (!runtimeBusyRef.current) {
        setRuntime(nextRuntime);
        setProtocol(nextRuntime.protocol ?? "https");
      }
      if (!productionBusyRef.current) setProductionRuntime(nextProductionRuntime);
      setJobs(nextJobs);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { loadingRef.current = false; }
  }, []);
  // Deploy states hash the Web and Firebase sources (about 0.4 to 2.5 seconds), so they load in the background:
  // once on open, when a deploy job ends, and every minute in case files changed. Their rows show a placeholder meanwhile.
  const loadStates = useCallback(async () => {
    if (statesLoadingRef.current) return;
    statesLoadingRef.current = true;
    try {
      await Promise.all((["development", "production"] as const).map(async (target) => {
        const state = await window.getgo.getDeploymentState(target);
        setStates((current) => ({ ...current, [target]: state }));
      }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { statesLoadingRef.current = false; }
  }, []);
  useEffect(() => {
    void load();
    void loadStates();
    const timer = window.setInterval(() => void load(), 2000);
    const statesTimer = window.setInterval(() => void loadStates(), 60_000);
    return () => { window.clearInterval(timer); window.clearInterval(statesTimer); };
  }, [load, loadStates]);
  // A deploy or build that ends changes what is deployed, so read the states again then.
  const activeDeployKey = jobs?.jobs.filter((job) => job.kind === "deploy" && activeStatuses.includes(job.status)).map((job) => job.id).sort().join(",") ?? "";
  const previousDeployKey = useRef(activeDeployKey);
  useEffect(() => {
    if (previousDeployKey.current && previousDeployKey.current !== activeDeployKey) void loadStates();
    previousDeployKey.current = activeDeployKey;
  }, [activeDeployKey, loadStates]);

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
  // The same code with the Prod Firebase, on its own port. It uses the Dev server's protocol, so the preview can switch.
  const controlProductionRuntime = async (action: "start" | "restart" | "stop") => {
    setProductionBusy(action);
    setError(null);
    try {
      setProductionRuntime(action === "start"
        ? await window.getgo.startLocalWebRuntime("web-production", "production", protocol)
        : action === "restart"
          ? await window.getgo.restartLocalWebRuntime("web-production", "production", protocol)
          : await window.getgo.stopLocalWebRuntime("web-production"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setProductionBusy(null); }
  };
  const startDeploy = (component: "web" | "firebase", target: DeployTarget) => {
    auth.requireAuth(() => void (async () => {
      setDeployBusy(`${component}:${target}`); setError(null);
      try { setJobs(await window.getgo.startDeployment("deploy", component, target, "web")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setDeployBusy(null); }
    })());
  };

  // The page renders at once in its ready layout; a row whose data has not arrived yet shows skeletons in place.
  if (!runtime && error) return <ui.ErrorFrame message={error} />;
  const jobList = jobs?.jobs ?? [];
  const controlSkeletons = (...widths: string[]) => <ui.ControlGroup>{widths.map((width, index) => <ui.Skeleton key={index} shape="control" width={width} />)}</ui.ControlGroup>;
  const deploying = (component: "web" | "firebase", target: DeployTarget) => deployBusy === `${component}:${target}`
    || jobList.some((job) => job.kind === "deploy" && job.component === component && job.target === target && activeStatuses.includes(job.status));
  const stateLabel = (state: DeploymentComponentState) => state.status === "up-to-date" ? copy.stateUpToDate
    : state.status === "changed" ? copy.stateChanged
      : state.status === "not-deployed" ? copy.stateNotDeployed
        : copy.stateBuildRequired;
  // Any state other than up to date needs attention, so it shows in the warning color.
  const stateText = (state: DeploymentComponentState) => <span className={state.status === "up-to-date" ? undefined : "v2-inline-warning"}>{stateLabel(state)}</span>;
  const confirmDeploy = (label: string, description: string, production: boolean, run: () => void, busy: boolean, icon = <Rocket />) =>
    <ui.ConfirmPopover label={label} description={description} triggerLabel={copy.deploy} confirmLabel={copy.deploy} cancelLabel={(locale === "vi" ? vi : en).v2WebGit.cancel}
      icon={icon} color={production ? "danger" : "primary"} busy={busy} disabled={anyDeploying} onConfirm={async () => run()} />;
  const online = runtime?.status === "online";
  const labelOf = (value: LocalWebRuntimeSnapshot | null) => value?.status === "online" ? copy.online : value?.status === "starting" ? copy.starting : value?.status === "error" ? copy.runtimeError : copy.offline;
  const runtimeLabel = labelOf(runtime);
  const productionOnline = productionRuntime?.status === "online";
  // Deploy states arrive after the page shows (they hash the sources); until then their rows show skeletons.
  const backend = states.development?.rules;
  const backendDeploying = deploying("firebase", "development");
  // Firebase deploys share one CLI session and project state, so while any deploy runs, no other can start.
  const anyDeploying = deployBusy !== null || jobList.some((job) => job.kind === "deploy" && (job.component === "web" || job.component === "firebase") && activeStatuses.includes(job.status));
  // The latest Dev backend job explains what is happening: its progress while it runs, its error if it failed.
  const backendJob = jobList
    .filter((job) => job.kind === "deploy" && job.component === "firebase" && job.target === "development")
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
  const backendFailed = !backendDeploying && backendJob?.status === "failed" ? backendJob : undefined;
  // A Function codebase whose Secret Manager secrets are missing on Dev is skipped by every deploy, so its
  // changes stay "not deployed". Everything else is live; say which secrets are missing instead of redeploying.
  const backendDetails = backendJob?.status === "completed" ? (backendJob.report?.steps ?? []).flatMap((step) => step.details) : [];
  const missingSecrets = backendDetails.map((line) => /Missing Firebase Functions secrets in [^:]+:\s*(.+)$/.exec(line)?.[1]).find(Boolean);
  const skippedCodebases = backendDetails.map((line) => /^\s*(\S+)\s+⚠️\s+skipped \(missing secret\)/.exec(line)?.[1]).filter((name): name is string => Boolean(name));
  const onlySkippedChanged = Boolean(missingSecrets) && skippedCodebases.length > 0 && backend?.status === "changed"
    && backend.items.filter((item) => item.changed).every((item) => item.id === "firebase-inputs" || skippedCodebases.some((codebase) => item.id.startsWith(`functions:${codebase}:`)));
  const backendReady = backend?.status === "up-to-date" || onlySkippedChanged;
  const preparing = runtimeBusy === "start" || runtime?.status === "starting" || backendDeploying;
  const ready = online && backendReady;
  // Deployed sites open in the localhost device preview (it frames them); without localhost, open the site itself.
  const sitePreviewUrl = (webUrl: string) => {
    if (!online || !runtime) return webUrl;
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
    <ui.PageHeader title="Web" actions={!backend || !runtime
      ? <ui.Skeleton shape="control" width="11em" />
      : ready
      ? <span className="v2-ready-badge"><CheckCircle2 aria-hidden="true" />{copy.readyToTest}</span>
      : backendReady || anyDeploying
        ? <ui.Button variant="solid" color="primary" icon={<Play />} loading={preparing} disabled={preparing || (online && anyDeploying)} onClick={prepare}>{copy.prepareLocal}</ui.Button>
        // Getting ready deploys the Dev backend, so it asks first like every deploy.
        : <ui.ConfirmPopover label={copy.prepareLocal} description={copy.devDeployConfirm.replace("{job}", copy.devBackend)} triggerLabel={copy.prepareLocal}
          confirmLabel={copy.prepareLocal} cancelLabel={(locale === "vi" ? vi : en).v2WebGit.cancel} icon={<Play />} color="primary" busy={preparing} onConfirm={async () => prepare()} />} />
    {error && <ui.ErrorFrame message={error} />}
    <h2 className="v2-section-title">{copy.stageLocal}</h2>
    <V2ActionList>
      <V2ActionRow icon={<MonitorPlay />} tone={online ? "success" : "primary"} title={copy.localhost} loading={!runtime} loadingLabel={copy.loadingLocal}
        description={online && runtime ? <a href={runtime.url} onClick={(event) => { event.preventDefault(); void window.getgo.openExternal(runtime.url); }}>{runtime.url}</a> : runtimeLabel}
        actions={!runtime ? controlSkeletons("6em", "7em") : <ui.ControlGroup>
          {!online ? <>
            <ui.Select value={protocol} disabled={Boolean(runtimeBusy)} options={[{ value: "https", label: "HTTPS" }, { value: "http", label: "HTTP" }]} onValueChange={(value) => setProtocol(value as LocalWebProtocol)} />
            <ui.Button variant="solid" color="primary" icon={<Play />} loading={runtimeBusy === "start" || runtime.status === "starting"} onClick={() => void controlRuntime("start")}>{copy.startLocal}</ui.Button>
          </> : <>
            <ui.Button variant="solid" color="primary" icon={<MonitorPlay />} onClick={() => void window.getgo.openExternal(new URL("/__preview", runtime.url).href)}>{copy.openLocal}</ui.Button>
            <ui.Button icon={<RefreshCw />} loading={runtimeBusy === "restart"} onClick={() => void controlRuntime("restart")}>{copy.restartLocal}</ui.Button>
            <ui.Button color="danger" icon={<Square />} loading={runtimeBusy === "stop"} onClick={() => void controlRuntime("stop")}>{copy.stopLocal}</ui.Button>
          </>}
        </ui.ControlGroup>} />
      <V2ActionRow icon={<MonitorPlay />} tone={productionOnline ? "warning" : "neutral"} title={copy.localhostProduction} loading={!productionRuntime} loadingLabel={copy.loadingLocal}
        description={<>{productionOnline && productionRuntime ? <a href={productionRuntime.url} onClick={(event) => { event.preventDefault(); void window.getgo.openExternal(productionRuntime.url); }}>{productionRuntime.url}</a> : labelOf(productionRuntime)} · <span className="v2-inline-warning">{copy.localhostProductionWarning}</span></>}
        actions={!productionRuntime ? controlSkeletons("7em") : productionOnline ? <ui.ControlGroup>
          <ui.Button icon={<MonitorPlay />} onClick={() => void window.getgo.openExternal(new URL("/__preview", productionRuntime.url).href)}>{copy.openLocal}</ui.Button>
          <ui.Button icon={<RefreshCw />} loading={productionBusy === "restart"} onClick={() => void controlProductionRuntime("restart")}>{copy.restartLocal}</ui.Button>
          <ui.Button color="danger" icon={<Square />} loading={productionBusy === "stop"} onClick={() => void controlProductionRuntime("stop")}>{copy.stopLocal}</ui.Button>
        </ui.ControlGroup> : <ui.Button icon={<Play />} loading={productionBusy === "start" || productionRuntime.status === "starting"} onClick={() => void controlProductionRuntime("start")}>{copy.startLocal}</ui.Button>} />
      <WebGitRow locale={locale} localhostOnline={online} jobs={jobs} />
      <V2ActionRow icon={<CloudCog />} tone={!backend ? "neutral" : backendReady ? "success" : "warning"} active={backendDeploying} title={copy.devBackend}
        loading={!backend && !backendDeploying && !backendFailed} loadingLabel={copy.loadingState}
        description={backendDeploying
          ? <>{backendJob?.progressLabel ?? copy.running} · {copy.devBackendDescription}</>
          : backendFailed
            ? <span className="v2-inline-error">{copy.deployFailed}: {backendFailed.error ?? backendFailed.progressLabel}</span>
            : onlySkippedChanged
              ? <span className="v2-inline-warning">{copy.functionsSkipped.replace("{codebases}", skippedCodebases.join(", ")).replace("{secrets}", missingSecrets!)}</span>
              : backend && <>{stateText(backend)} · {copy.devBackendDescription}</>}
        extra={backendDeploying && backendJob ? <div className="v2-native-progress" role="status">
          <span>{backendJob.progressLabel ?? copy.running}</span>
          <progress max={Math.max(backendJob.total, 1)} value={backendJob.completed} />
          <small>{backendJob.completed}/{backendJob.total}</small>
        </div> : undefined}
        actions={!backend ? controlSkeletons("9em") : backendReady
          ? <ui.Button icon={<ExternalLink />} onClick={() => void window.getgo.openExternal(states.development!.firebaseConsoleUrl)}>{copy.openConsole}</ui.Button>
          : confirmDeploy(copy.deployToDev, copy.devDeployConfirm.replace("{job}", copy.devBackend), false, () => startDeploy("firebase", "development"), backendDeploying, <CloudCog />)} />
    </V2ActionList>
    <h2 className="v2-section-title">{copy.deployWebTitle}</h2>
    <V2ActionList className="v2-compact-list">
      {(["development", "production"] as const).map((target) => {
        const snapshot = states[target];
        const busy = deploying("web", target);
        const production = target === "production";
        return <V2ActionRow key={target} icon={<Rocket />} tone={production ? "warning" : "primary"} active={busy} loading={!snapshot} loadingLabel={copy.loadingState}
          title={production ? copy.productionTarget : copy.devTarget}
          description={snapshot && stateText(snapshot.web)}
          actions={!snapshot ? controlSkeletons("5.5em", "7em") : <ui.ControlGroup>
            <ui.Button icon={<ExternalLink />} disabled={!snapshot.webUrl} title={online ? undefined : copy.previewNeedsLocal} onClick={() => void window.getgo.openExternal(sitePreviewUrl(snapshot.webUrl))}>{copy.openSite}</ui.Button>
            {confirmDeploy(production ? copy.productionTarget : copy.devTarget,
              (production ? copy.productionDeployConfirm : copy.devDeployConfirm).replace("{job}", copy.webJob), production, () => startDeploy("web", target), busy)}
          </ui.ControlGroup>} />;
      })}
    </V2ActionList>
  </section>;
}
