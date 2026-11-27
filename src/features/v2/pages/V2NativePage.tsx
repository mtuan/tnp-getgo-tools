import { Cable, ExternalLink, Play, UploadCloud } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentOperation } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";

export function V2NativePage({ locale, platform }: {
  locale: AppSettings["locale"];
  platform: "ios" | "android";
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState<DeploymentOperation | "open" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const component = `mobile-${platform}` as const;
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
  const run = (operation: DeploymentOperation, target: "development" | "production") => {
    if (operation === "deploy" && !window.confirm(copy.storeDeployConfirm.replace("{destination}", platform === "ios" ? copy.testFlight : copy.internalTesting))) return;
    const execute = async () => {
      setBusy(operation); setError(null);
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
  const title = platform === "ios" ? copy.iosTitle : copy.androidTitle;
  const storeAction = platform === "ios" ? copy.testFlight : copy.internalTesting;
  const progress = (operation: DeploymentOperation) => {
    if (activeOnPage?.operation !== operation) return null;
    return <div className="v2-native-progress" role="status">
      <span>{activeOnPage.progressLabel ?? copy.running}</span>
      <progress max={Math.max(activeOnPage.total, 1)} value={activeOnPage.completed} />
      <small>{activeOnPage.completed}/{activeOnPage.total}</small>
    </div>;
  };
  return <section className="v2-job-page">
    <ui.PageHeader title={title} description={copy.nativeDescription} actions={<ui.Button icon={<ExternalLink />} loading={busy === "open"} disabled={Boolean(active)} onClick={() => void openProject()}>{copy.openNativeProject}</ui.Button>} />
    {error && <ui.ErrorFrame message={error} />}
    <V2ActionList>
      <V2ActionRow icon={<Play />} title={copy.simulator} description={platform === "ios" ? copy.iosSimulatorDescription : copy.androidSimulatorDescription} details={[{ label: copy.status, value: copy.fastLocalTest }]} active={activeOnPage?.operation === "run"} extra={progress("run")} actions={<ui.Button variant="solid" color="primary" icon={<Play />} loading={busy === "run" || activeOnPage?.operation === "run"} disabled={Boolean(active)} onClick={() => run("run", "development")}>{copy.runSimulator}</ui.Button>} />
      <V2ActionRow icon={<Cable />} title={copy.connectedDevice} description={copy.connectedDeviceDescription} details={[{ label: copy.status, value: copy.realDeviceTest }]} active={activeOnPage?.operation === "run-device"} extra={progress("run-device")} actions={<ui.Button variant="solid" color="primary" icon={<Cable />} loading={busy === "run-device" || activeOnPage?.operation === "run-device"} disabled={Boolean(active)} onClick={() => run("run-device", "development")}>{copy.runDevice}</ui.Button>} />
      <V2ActionRow icon={<UploadCloud />} tone="warning" title={storeAction} description={platform === "ios" ? copy.testFlightDescription : copy.internalTestingDescription} details={[{ label: copy.status, value: copy.storeBuildNote }]} active={activeOnPage?.operation === "deploy"} extra={progress("deploy")} actions={<ui.Button variant="solid" color="primary" icon={<UploadCloud />} loading={busy === "deploy" || activeOnPage?.operation === "deploy"} disabled={Boolean(active)} onClick={() => run("deploy", "production")}>{storeAction}</ui.Button>} />
    </V2ActionList>
    {active && !activeOnPage && <div className="v2-active-job" role="status">{copy.otherNativeRunning}</div>}
  </section>;
}
