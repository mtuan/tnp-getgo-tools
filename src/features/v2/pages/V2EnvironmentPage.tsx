import { CloudCog, ExternalLink, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentStateSnapshot, WebDeploymentTarget } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";
import { ContentV3DeployPanel } from "../components/ContentV3DeployPanel";

/** One Firebase project (Dev or Prod): its backend (rules, indexes, Functions) and its Content V3. */
export function V2EnvironmentPage({ locale, target }: {
  locale: AppSettings["locale"];
  target: Extract<WebDeploymentTarget, "development" | "production">;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [state, setState] = useState<DeploymentStateSnapshot | null>(null);
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const loadRuntime = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const [nextState, nextJobs] = await Promise.all([window.getgo.getDeploymentState(target), window.getgo.getBackgroundJobs()]);
      setState(nextState);
      setJobs(nextJobs);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { loadingRef.current = false; }
  }, [target]);
  useEffect(() => {
    setState(null);
    setError(null);
    void loadRuntime();
    const timer = window.setInterval(() => void loadRuntime(), 2000);
    return () => window.clearInterval(timer);
  }, [loadRuntime]);
  const deploy = () => {
    if (target === "production" && !window.confirm(copy.productionDeployConfirm.replace("{job}", copy.firebaseJob))) return;
    auth.requireAuth(() => void (async () => {
    setBusy(true); setError(null);
    try { setJobs(await window.getgo.startDeployment("deploy", "firebase", target, "web")); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
    })());
  };
  if (!state || !jobs) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingEnvironment} />;
  const active = jobs.jobs.some((job) => job.kind === "deploy" && job.component === "firebase" && job.target === target && ["queued", "running", "paused"].includes(job.status));
  const backend = state.rules;
  return <section className="v2-job-page">
    <ui.PageHeader title={copy.environmentTitle.replace("{environment}", target)} />
    {error && <ui.ErrorFrame message={error} />}
    <V2ActionList><V2ActionRow icon={<CloudCog />} title={copy.firebaseJob} description={copy.firebaseJobDescription} details={[
      { label: copy.status, value: backend.status },
      { label: copy.localVersion, value: backend.buildVersion ?? "—" },
      { label: copy.deployedVersion, value: backend.deployedVersion ?? "—" },
    ]} actions={<ui.ControlGroup>
      <ui.Button icon={<ExternalLink />} onClick={() => void window.getgo.openExternal(state.firebaseConsoleUrl)}>{copy.openConsole}</ui.Button>
      <ui.Button variant="solid" color="primary" icon={<Rocket />} loading={busy || active} onClick={deploy}>{copy.deploy}</ui.Button>
    </ui.ControlGroup>} /></V2ActionList>
    <ContentV3DeployPanel locale={locale} target={target} jobs={jobs} />
  </section>;
}
