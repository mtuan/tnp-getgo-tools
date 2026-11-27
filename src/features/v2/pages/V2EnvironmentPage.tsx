import { CloudCog, ExternalLink, Rocket, UploadCloud } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, BackgroundJobsSnapshot, ContentV2RouteData, DeploymentStateSnapshot, WebDeploymentTarget } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";

export function V2EnvironmentPage({ locale, target }: {
  locale: AppSettings["locale"];
  target: Extract<WebDeploymentTarget, "development" | "production">;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [state, setState] = useState<DeploymentStateSnapshot | null>(null);
  const [content, setContent] = useState<ContentV2RouteData | null>(null);
  const [jobs, setJobs] = useState<BackgroundJobsSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<Set<string>>(new Set());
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
    let active = true;
    setState(null);
    setContent(null);
    setError(null);
    void Promise.all([window.getgo.getDeploymentState(target), window.getgo.getBackgroundJobs(), window.getgo.loadContentV2Route()])
      .then(([nextState, nextJobs, nextContent]) => {
        if (!active) return;
        setState(nextState); setJobs(nextJobs); setContent(nextContent);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    const timer = window.setInterval(() => void loadRuntime(), 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [loadRuntime, target]);
  const deploy = () => {
    if (target === "production" && !window.confirm(copy.productionDeployConfirm.replace("{job}", copy.firebaseJob))) return;
    auth.requireAuth(() => void (async () => {
    setBusy(true); setError(null);
    try { setJobs(await window.getgo.startDeployment("deploy", "firebase", target, "web")); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
    })());
  };
  const publishTopic = (topicId: string) => {
    if (target === "production" && !window.confirm(copy.productionTopicConfirm)) return;
    auth.requireAuth(() => void (async () => {
    setPublishing((current) => new Set(current).add(topicId)); setError(null);
    try {
      const result = await window.getgo.publishContentV2Topic(topicId);
      setContent((current) => current ? { ...current, content: { ...current.content, topics: current.content.topics.map((topic) => topic.id === topicId ? { ...topic, publishedHash: result.contentHash, publishedAt: result.publishedAt } : topic) } } : current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setPublishing((current) => { const next = new Set(current); next.delete(topicId); return next; }); }
    })());
  };
  if (!state || !content || !jobs) return error ? <ui.ErrorFrame message={error} /> : <ui.PageLoading label={copy.loadingEnvironment} />;
  const active = jobs.jobs.some((job) => job.kind === "deploy" && job.component === "firebase" && job.target === target && ["queued", "running", "paused"].includes(job.status));
  const deployPanel = () => {
    const componentState = state.rules;
    return <V2ActionList><V2ActionRow icon={<CloudCog />} title={copy.firebaseJob} description={copy.firebaseJobDescription} details={[
          { label: copy.status, value: componentState.status },
          { label: copy.localVersion, value: componentState.buildVersion ?? "—" },
          { label: copy.deployedVersion, value: componentState.deployedVersion ?? "—" },
        ]} actions={<ui.ControlGroup>
          <ui.Button icon={<ExternalLink />} onClick={() => void window.getgo.openExternal(state.firebaseConsoleUrl)}>{copy.openConsole}</ui.Button>
          <ui.Button variant="solid" color="primary" icon={<Rocket />} loading={busy} disabled={active} onClick={deploy}>{copy.deploy}</ui.Button>
        </ui.ControlGroup>} /></V2ActionList>;
  };
  const topicRows = content.content.topics;
  const topicColumns: ui.DataColumn<(typeof topicRows)[number]>[] = [
    { key: "topic", title: copy.topic, render: (topic) => <span><strong>{topic.title}</strong><small className="ui-table-secondary">{topic.id}</small></span> },
    { key: "quizzes", title: copy.quizzes, width: 100, align: "center", render: (topic) => topic.quizCount },
    { key: "state", title: copy.status, width: 140, render: (topic) => <ui.StatusBadge tone={topic.publishedHash === topic.localHash ? "success" : "warning"}>{topic.publishedHash === topic.localHash ? copy.upToDate : copy.changed}</ui.StatusBadge> },
    { key: "action", title: "", width: 150, align: "right", render: (topic) => <ui.Button variant="solid" color="primary" icon={<UploadCloud />} loading={publishing.has(topic.id)} disabled={publishing.size > 0} onClick={() => publishTopic(topic.id)}>{copy.deployTopic}</ui.Button> },
  ];
  return <section className="v2-job-page">
    <ui.PageHeader title={copy.environmentTitle.replace("{environment}", target)} description={copy.environmentDescription} />
    {error && <ui.ErrorFrame message={error} />}
    {deployPanel()}
    <ui.Panel title={copy.topicDeployment} description={copy.topicDeploymentDescription.replace("{environment}", target)}>
      <ui.DataTable embedded rows={topicRows} columns={topicColumns} rowKey={(topic) => topic.id} ariaLabel={copy.topicDeployment} emptyText={copy.noTopics} />
    </ui.Panel>
  </section>;
}
