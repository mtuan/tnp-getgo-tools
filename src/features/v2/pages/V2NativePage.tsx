import { Cable, ExternalLink, Play, Rocket, UploadCloud } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentOperation, NativeRunRecord } from "../../../shared/domain/models";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow, type V2ActionDetail } from "../components/V2ActionList";

type NativeTarget = "development" | "production";
type NativeTask = `${DeploymentOperation}:${NativeTarget}`;
const activeStatuses = ["queued", "running", "paused"];

/**
 * iOS or Android development, laid out like the Web page. Local testing (simulator, connected device) is the
 * everyday job and comes first; publishing to the stores is a compact secondary section.
 */
export function V2NativePage({ locale, platform, onNavigate }: {
  locale: AppSettings["locale"];
  platform: "ios" | "android";
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [loadedJobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState<NativeTask | "open" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const component = `mobile-${platform}` as const;
  const ios = platform === "ios";
  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try { setJobs(await window.getgo.getBackgroundJobs()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { loadingRef.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 1000);
    return () => window.clearInterval(timer);
  }, [load]);
  const store = (target: NativeTarget) => ios ? copy.storeTestFlight : target === "production" ? copy.storePlay : copy.storeInternalTesting;
  const run = (operation: DeploymentOperation, target: NativeTarget) => {
    if (operation === "deploy" && !window.confirm(copy.storeDeployConfirm.replace("{destination}", `${store(target)} (${target === "production" ? copy.productionStoreBuild : copy.devStoreBuild})`))) return;
    const execute = async () => {
      setBusy(`${operation}:${target}`); setError(null);
      try { setJobs(await window.getgo.startDeployment(operation, component, target, "web")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setBusy(null); }
    };
    if (operation === "deploy") auth.requireAuth(() => void execute());
    else void execute();
  };
  const openProject = async () => {
    setBusy("open"); setError(null);
    try { await window.getgo.openNativeProject(platform, "development", "web"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(null); }
  };
  // The page shows at once: until the (cheap) jobs list arrives, its rows show their descriptions and the
  // actions stay disabled, so nothing moves when it does.
  const jobs = loadedJobs ?? { aiConcurrency: 0, jobs: [] };

  // iOS and Android builds share signing, Gradle and Xcode state, so while any native job runs, no other can start.
  const active = jobs.jobs.find((job) => (job.component === "mobile-ios" || job.component === "mobile-android") && activeStatuses.includes(job.status));
  const locked = Boolean(active) || busy !== null || !loadedJobs;
  const latest = (operation: DeploymentOperation, target: NativeTarget) => jobs.jobs
    .filter((job) => job.component === component && job.operation === operation && job.target === target)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
  const running = (operation: DeploymentOperation, target: NativeTarget) => busy === `${operation}:${target}`
    || (active?.component === component && active.operation === operation && active.target === target);

  const finishedTime = (record: NativeRunRecord) =>
    `${new Date(record.finishedAt).toLocaleString(locale === "vi" ? "vi-VN" : "en-GB", { dateStyle: "medium", timeStyle: "short" })} (${relativeTime(record.finishedAt, locale)})`;
  const recordVersion = (record: NativeRunRecord) => record.version
    ? `${record.version}${record.buildNumber ? ` (${record.buildNumber})` : ""} · ` : "";
  /** Last success and last failure of a publish row. The failure is red until a later run succeeds. */
  const runFacts = (operation: DeploymentOperation, target: NativeTarget): V2ActionDetail[] => {
    const history = jobs.nativeRuns?.find((item) => item.operation === operation && item.component === component && item.target === target);
    const { lastSuccess, lastFailure } = history ?? {};
    const unresolved = lastFailure && (!lastSuccess || lastFailure.finishedAt > lastSuccess.finishedAt);
    const reason = lastFailure?.error?.split(/\r?\n/).find((line) => line.trim())?.trim();
    const jobExists = lastFailure && jobs.jobs.some((job) => job.id === lastFailure.jobId);
    return [
      { label: operation === "deploy" ? copy.lastPublish : copy.lastRun,
        value: lastSuccess ? `${recordVersion(lastSuccess)}${finishedTime(lastSuccess)}` : copy.noRunRecord },
      { label: copy.lastFailure, value: lastFailure
        ? <span className="v2-run-failure">
          <span className={unresolved ? "v2-inline-error" : undefined} title={lastFailure.error}>{recordVersion(lastFailure)}{finishedTime(lastFailure)}{reason ? ` · ${reason}` : ""}</span>
          {jobExists && <ui.Button variant="text" onClick={() => onNavigate(`/v2/jobs/${encodeURIComponent(lastFailure.jobId)}`)}>{copy.viewJob}</ui.Button>}
        </span>
        : copy.noFailureRecord },
    ];
  };

  /** One task row: shows progress while it runs. A publish row lists its last success and failure; a local one shows the error if its last run failed. */
  const taskRow = ({ operation, target, icon, title, description, label, solid, tone = "primary", history = false }: {
    operation: DeploymentOperation; target: NativeTarget; icon: ReactNode; title: string; description: string;
    label: string; solid: boolean; tone?: "primary" | "warning"; history?: boolean;
  }) => {
    const job = latest(operation, target);
    const isRunning = running(operation, target);
    const failed = !history && !isRunning && job?.status === "failed" ? job : undefined;
    return <V2ActionRow key={`${operation}:${target}`} icon={icon} tone={tone} active={isRunning} title={title}
      description={failed
        ? <span className="v2-inline-error">{copy.runFailed}: {failed.error ?? failed.progressLabel}</span>
        : description}
      details={history ? runFacts(operation, target) : []} loading={history && !loadedJobs}
      extra={isRunning && job && activeStatuses.includes(job.status) ? <div className="v2-native-progress" role="status">
        <span>{job.progressLabel ?? copy.running}</span>
        <progress max={Math.max(job.total, 1)} value={job.completed} />
        <small>{job.completed}/{job.total}</small>
      </div> : undefined}
      actions={<ui.Button variant={solid ? "solid" : undefined} color={solid ? "primary" : undefined} icon={icon}
        loading={isRunning} disabled={locked} onClick={() => run(operation, target)}>{label}</ui.Button>} />;
  };

  return <section className="v2-job-page v2-platform-page">
    <ui.PageHeader title={ios ? "iOS" : "Android"} actions={<ui.Button icon={<ExternalLink />} loading={busy === "open"} disabled={Boolean(active) || !loadedJobs} onClick={() => void openProject()}>{copy.openNativeProject}</ui.Button>} />
    {error && <ui.ErrorFrame message={error} />}
    {active && active.component !== component && <div className="v2-active-job" role="status">{copy.otherNativeRunning}</div>}
    <h2 className="v2-section-title">{copy.stageLocal}</h2>
    <V2ActionList>
      {taskRow({ operation: "run", target: "development", icon: <Play />, title: copy.simulator,
        description: ios ? copy.iosSimulatorDescription : copy.androidSimulatorDescription, label: copy.runSimulator, solid: true })}
      {taskRow({ operation: "run-device", target: "development", icon: <Cable />, title: copy.connectedDevice,
        description: copy.connectedDeviceDescription, label: copy.runDevice, solid: true })}
    </V2ActionList>
    <h2 className="v2-section-title">{copy.publishTitle}</h2>
    <V2ActionList className="v2-compact-list v2-publish-list">
      {taskRow({ operation: "deploy", target: "development", icon: <UploadCloud />, title: `${store("development")} · ${copy.devTarget}`,
        description: ios ? copy.testFlightDevNote : copy.internalTestingDevNote, label: copy.upload, solid: false, history: true })}
      {taskRow({ operation: "run-device", target: "production", icon: <Cable />, title: copy.productionDevice,
        description: copy.productionDeviceDescription, label: copy.runDevice, solid: false, tone: "warning", history: true })}
      {taskRow({ operation: "deploy", target: "production", icon: <Rocket />, title: `${store("production")} · ${copy.productionTarget}`,
        description: ios ? copy.testFlightProductionNote : copy.playProductionNote, label: copy.upload, solid: false, tone: "warning", history: true })}
    </V2ActionList>
  </section>;
}
