import { CloudCog, ExternalLink, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, DeploymentStateSnapshot, WebDeploymentTarget } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";
import { ContentV3DeployPanel } from "../components/ContentV3DeployPanel";
import { EnvironmentConfigurationsTab } from "../components/EnvironmentConfigurationsTab";
import { EnvironmentConfigurationPage, environmentConfigurationIds, type EnvironmentConfigurationId } from "../components/EnvironmentConfigurationPage";
import { EnvironmentMarketTab } from "../../market-preview/components/EnvironmentMarketTab";
import { confirmDeploy, deployButtonColor } from "../domain/deploy-confirm";
import { EnvironmentSignInBanner, NotSignedInStatus, useEnvironmentSignIn } from "../components/EnvironmentSignIn";

type EnvironmentTab = "firebase" | "market" | "quizzes" | "quizzes-v2" | "configurations";
/** Last backend status per environment, so coming back to the page shows it at once while it refreshes. */
const backendCache = new Map<string, DeploymentStateSnapshot>();
const emptyJobs: BackgroundJobsSnapshot = { aiConcurrency: 0, jobs: [] };

/** One Firebase project (Dev or Prod): its backend (rules, indexes, Functions) and its Content V3. */
export function V2EnvironmentPage({ locale, target, route, onNavigate }: {
  locale: AppSettings["locale"];
  target: WebDeploymentTarget;
  /** /v2/environments/<target>/<content folder path>: the Content V3 folder shown, one level at a time. */
  route: string;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const root = `/v2/environments/${target}`;
  // /v2/environments/<target>[/<content folder path>]?tab=firebase|market|quizzes|configurations. A folder path is the
  // Quizzes tab's folder, so without a tab param it opens that tab.
  const url = new URL(route, "app://getgo");
  const folders = url.pathname.slice(root.length).split("/").filter(Boolean).map(decodeURIComponent);
  const tabParam = url.searchParams.get("tab");
  const tab: EnvironmentTab = tabParam === "firebase" || tabParam === "market" || tabParam === "quizzes" || tabParam === "quizzes-v2" || tabParam === "configurations" ? tabParam : folders.length ? "quizzes" : "firebase";
  const [state, setState] = useState<DeploymentStateSnapshot | null>(() => backendCache.get(target) ?? null);
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  useEffect(() => { if (state) backendCache.set(target, state); }, [state, target]);
  // Deploying needs this environment's sign-in: shown up front (header status and banner), never as a dialog on Deploy.
  const signIn = useEnvironmentSignIn(target, state?.firebaseProject ?? null);
  const signInBanner = <EnvironmentSignInBanner locale={locale} target={target} signIn={signIn} projectId={state?.firebaseProject ?? null} />;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  // The backend status hashes the rules and Functions sources: read it when the Firebase tab opens, when the
  // window regains focus and when a Firebase deploy finishes, never on a timer. The jobs list is cheap and polls.
  const loadState = useCallback(async () => {
    if (tab !== "firebase" || loadingRef.current) return;
    loadingRef.current = true;
    try { setState(await window.getgo.getDeploymentState(target)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { loadingRef.current = false; }
  }, [tab, target]);
  const loadJobs = useCallback(async () => {
    try { setJobs(await window.getgo.getBackgroundJobs()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  useEffect(() => {
    setState(backendCache.get(target) ?? null);
    setError(null);
    void loadState();
    window.addEventListener("focus", loadState);
    return () => window.removeEventListener("focus", loadState);
  }, [loadState, target]);
  useEffect(() => {
    void loadJobs();
    const timer = window.setInterval(() => void loadJobs(), 2000);
    return () => window.clearInterval(timer);
  }, [loadJobs]);
  const active = jobs?.jobs.some((job) => job.kind === "deploy" && job.component === "firebase" && job.target === target && ["queued", "running", "paused"].includes(job.status)) ?? false;
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active) void loadState();
    wasActive.current = active;
  }, [active, loadState]);
  const deploy = () => {
    if (!confirmDeploy(target, copy.productionDeployConfirm.replace("{job}", copy.firebaseJob), copy.deployConfirm.replace("{job}", copy.firebaseJob))) return;
    void (async () => {
      setBusy(true); setError(null);
      try { setJobs(await window.getgo.startDeployment("deploy", "firebase", target, "web")); }
      catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setBusy(false); }
    })();
  };
  const title = copy.environmentTitle.replace("{environment}", target);
  const tabs = <ui.Tabs<EnvironmentTab> variant="underline" ariaLabel={title} value={tab}
    onChange={(next) => onNavigate(`${root}?tab=${next}`)} items={[
      { id: "firebase", label: copy.environmentTabFirebase },
      { id: "market", label: copy.environmentTabMarket },
      { id: "quizzes", label: copy.environmentTabQuizzes },
      { id: "quizzes-v2", label: copy.environmentTabQuizzesV2 },
      { id: "configurations", label: copy.environmentTabConfigurations },
    ]} />;
  // Only the Firebase tab waits for the backend status; the other tabs load their own data.
  // Bài thi V3 and Bài thi V2 are one page: the same folders, statuses and actions; only where Sync writes differs.
  if (tab === "quizzes" || tab === "quizzes-v2") return <section className="v2-job-page">
    {error && <ui.ErrorFrame message={error} />}
    <ContentV3DeployPanel key={tab} format={tab === "quizzes-v2" ? "v2" : "v3"} locale={locale} target={target} jobs={jobs ?? emptyJobs}
      folderPath={folders.join("/")} quizId={url.searchParams.get("quiz")} rootRoute={root}
      onNavigate={onNavigate} title={title} tabs={tabs} />
  </section>;
  if (tab === "market") return <section className="v2-job-page">
    <EnvironmentMarketTab locale={locale} target={target} projectId={state?.firebaseProject ?? null} route={route} root={root}
      title={title} tabs={tabs} onNavigate={onNavigate} />
  </section>;
  // A configuration's editor is a page below the Configurations tab: /v2/environments/<env>/<id>?tab=configurations.
  const configId = tab === "configurations" && folders.length === 1 && (environmentConfigurationIds as readonly string[]).includes(folders[0])
    ? folders[0] as EnvironmentConfigurationId : null;
  if (configId) return <EnvironmentConfigurationPage key={configId} locale={locale} target={target} configId={configId} route={route} onNavigate={onNavigate} />;
  if (tab === "configurations") return <section className="v2-job-page">
    <ui.PageHeader title={title} actions={signIn.signedInAs === null ? <NotSignedInStatus locale={locale} /> : undefined} />
    {tabs}
    {signInBanner}
    <EnvironmentConfigurationsTab locale={locale} target={target} onNavigate={onNavigate} signedIn={signIn.signedIn} />
  </section>;
  // The row keeps its ready layout while the backend status loads.
  const backend = state?.rules;
  return <section className="v2-job-page">
    <ui.PageHeader title={title} actions={signIn.signedInAs === null ? <NotSignedInStatus locale={locale} /> : undefined} />
    {tabs}
    {signInBanner}
    {error && <ui.ErrorFrame message={error} />}
    <V2ActionList><V2ActionRow icon={<CloudCog />} title={copy.firebaseJob} description={copy.firebaseJobDescription}
      loading={!state} loadingLabel={copy.loadingEnvironment} details={[
      { label: copy.status, value: backend?.status },
      { label: copy.localVersion, value: backend?.buildVersion ?? "—" },
      { label: copy.deployedVersion, value: backend?.deployedVersion ?? "—" },
    ]} actions={state ? <ui.ControlGroup>
      <ui.Button icon={<ExternalLink />} onClick={() => void window.getgo.openExternal(state.firebaseConsoleUrl)}>{copy.openConsole}</ui.Button>
      {signIn.signedIn && <ui.Button variant="solid" color={deployButtonColor(target)} icon={<Rocket />} loading={busy || active} onClick={deploy}>{copy.deploy}</ui.Button>}
    </ui.ControlGroup> : <ui.ControlGroup><ui.Skeleton shape="control" width="9em" /><ui.Skeleton shape="control" width="6em" /></ui.ControlGroup>} /></V2ActionList>
  </section>;
}
