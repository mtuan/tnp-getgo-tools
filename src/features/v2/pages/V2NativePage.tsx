import { Cable, ExternalLink, Play, Rocket, UploadCloud } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentOperation } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";
import { V2WorkflowStage } from "../components/V2WorkflowStage";

type NativeTarget = "development" | "production";
type NativeTask = `${DeploymentOperation}:${NativeTarget}`;

/** iOS or Android development in workflow order: local testing first, then a Dev store build, then Production. */
export function V2NativePage({ locale, platform }: {
  locale: AppSettings["locale"];
  platform: "ios" | "android";
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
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
  const storeDestination = (target: NativeTarget) => ios
    ? copy.testFlight
    : target === "production" ? copy.playProduction : copy.internalTesting;
  const run = (operation: DeploymentOperation, target: NativeTarget) => {
    if (operation === "deploy" && !window.confirm(copy.storeDeployConfirm.replace("{destination}", `${storeDestination(target)} (${target === "production" ? copy.productionStoreBuild : copy.devStoreBuild})`))) return;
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
  if (!jobs) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingNative} />;
  const active = jobs.jobs.find((job) => (job.component === "mobile-ios" || job.component === "mobile-android") && ["queued", "running", "paused"].includes(job.status));
  const activeOnPage = active?.component === component ? active : undefined;
  const isActive = (operation: DeploymentOperation, target: NativeTarget) => activeOnPage?.operation === operation && activeOnPage.target === target;
  const progress = (operation: DeploymentOperation, target: NativeTarget) => {
    if (!isActive(operation, target)) return null;
    return <div className="v2-native-progress" role="status">
      <span>{activeOnPage!.progressLabel ?? copy.running}</span>
      <progress max={Math.max(activeOnPage!.total, 1)} value={activeOnPage!.completed} />
      <small>{activeOnPage!.completed}/{activeOnPage!.total}</small>
    </div>;
  };
  const taskButton = (operation: DeploymentOperation, target: NativeTarget, icon: ReactNode, label: string, solid = true) => <ui.Button
    variant={solid ? "solid" : undefined}
    color={solid ? "primary" : undefined}
    icon={icon}
    loading={busy === `${operation}:${target}` || isActive(operation, target)}
    disabled={Boolean(active) || busy !== null}
    onClick={() => run(operation, target)}
  >{label}</ui.Button>;
  const uploadLabel = (target: NativeTarget) => ios ? copy.uploadTestFlight : target === "production" ? copy.uploadPlayProduction : copy.uploadInternalTesting;
  const storeRow = (target: NativeTarget) => <V2ActionRow
    icon={target === "production" ? <Rocket /> : <UploadCloud />}
    tone={target === "production" ? "warning" : "primary"}
    title={`${storeDestination(target)} · ${target === "production" ? copy.productionStoreBuild : copy.devStoreBuild}`}
    description={target === "production"
      ? (ios ? copy.testFlightProductionNote : copy.playProductionNote)
      : (ios ? copy.testFlightDevNote : copy.internalTestingDevNote)}
    active={isActive("deploy", target)}
    extra={progress("deploy", target)}
    actions={taskButton("deploy", target, <UploadCloud />, uploadLabel(target))} />;

  return <section className="v2-job-page v2-platform-page">
    <ui.PageHeader title={ios ? "iOS" : "Android"} actions={<ui.Button icon={<ExternalLink />} loading={busy === "open"} disabled={Boolean(active)} onClick={() => void openProject()}>{copy.openNativeProject}</ui.Button>} />
    <p className="v2-platform-intro">{ios ? copy.devIosDescription : copy.devAndroidDescription}</p>
    {error && <ui.ErrorFrame message={error} />}
    {active && !activeOnPage && <div className="v2-active-job" role="status">{copy.otherNativeRunning}</div>}
    <V2WorkflowStage step={1} featured title={copy.stageLocal} description={copy.stageLocalNativeDescription}>
      <V2ActionList>
        <V2ActionRow icon={<Play />} title={copy.simulator} description={ios ? copy.iosSimulatorDescription : copy.androidSimulatorDescription} details={[{ label: copy.status, value: copy.fastLocalTest }]} active={isActive("run", "development")} extra={progress("run", "development")} actions={taskButton("run", "development", <Play />, copy.runSimulator)} />
        <V2ActionRow icon={<Cable />} title={copy.connectedDevice} description={copy.connectedDeviceDescription} details={[{ label: copy.status, value: copy.realDeviceTest }]} active={isActive("run-device", "development")} extra={progress("run-device", "development")} actions={taskButton("run-device", "development", <Cable />, copy.runDevice)} />
      </V2ActionList>
    </V2WorkflowStage>
    <V2WorkflowStage step={2} title={copy.stageDev} description={ios ? copy.stageDevIosDescription : copy.stageDevAndroidDescription}>
      <V2ActionList>{storeRow("development")}</V2ActionList>
    </V2WorkflowStage>
    <V2WorkflowStage step={3} tone="warning" title={copy.stageProduction} description={ios ? copy.stageProductionIosDescription : copy.stageProductionAndroidDescription}>
      <V2ActionList>
        <V2ActionRow icon={<Cable />} title={copy.productionDevice} description={copy.productionDeviceDescription} active={isActive("run-device", "production")} extra={progress("run-device", "production")} actions={taskButton("run-device", "production", <Cable />, copy.runProductionDevice, false)} />
        {storeRow("production")}
      </V2ActionList>
    </V2WorkflowStage>
  </section>;
}
