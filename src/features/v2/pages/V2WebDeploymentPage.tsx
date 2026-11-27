import { ExternalLink, Rocket, Wrench } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentStateSnapshot, WebDeploymentTarget } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";

const targets = ["development", "production"] as const;

export function V2WebDeploymentPage({ locale }: { locale: AppSettings["locale"] }) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [states, setStates] = useState<Partial<Record<WebDeploymentTarget, DeploymentStateSnapshot>>>({});
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState<WebDeploymentTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const [development, production, nextJobs] = await Promise.all([
        window.getgo.getDeploymentState("development"),
        window.getgo.getDeploymentState("production"),
        window.getgo.getBackgroundJobs(),
      ]);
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
  const deploy = (target: typeof targets[number]) => {
    if (target === "production" && !window.confirm(copy.productionDeployConfirm.replace("{job}", copy.webJob))) return;
    auth.requireAuth(() => void (async () => {
      setBusy(target); setError(null);
      try { setJobs(await window.getgo.startDeployment("deploy", "web", target, "web")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setBusy(null); }
    })());
  };
  if (!jobs || targets.some((target) => !states[target])) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingEnvironment} />;
  return <section className="v2-job-page">
    <ui.PageHeader title={copy.webDeploymentTitle} description={copy.webDeploymentDescription} />
    {error && <ui.ErrorFrame message={error} />}
    <V2ActionList>
      {targets.map((target) => {
        const state = states[target]!.web;
        const active = jobs.jobs.some((job) => job.kind === "deploy" && job.component === "web" && job.target === target && ["queued", "running", "paused"].includes(job.status));
        const title = target === "development" ? copy.developmentProject : copy.productionProject;
        return <V2ActionRow key={target} icon={target === "development" ? <Wrench /> : <Rocket />} tone={target === "production" ? "warning" : "primary"} title={title} description={copy.webJobDescription} details={[
          { label: copy.status, value: state.status },
          { label: copy.localVersion, value: state.buildVersion ?? "—" },
          { label: copy.deployedVersion, value: state.deployedVersion ?? "—" },
        ]} actions={<ui.ControlGroup>
            <ui.Button icon={<ExternalLink />} disabled={!states[target]!.webUrl} onClick={() => void window.getgo.openExternal(states[target]!.webUrl)}>{copy.openDeployed}</ui.Button>
            <ui.Button variant="solid" color="primary" icon={<Rocket />} loading={busy === target || active} disabled={busy !== null || active} onClick={() => deploy(target)}>{copy.deploy}</ui.Button>
          </ui.ControlGroup>} />;
      })}
    </V2ActionList>
  </section>;
}
