import { ExternalLink, MonitorPlay, Play, RefreshCw, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings, LocalWebProtocol, LocalWebRuntimeSnapshot } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { V2ActionList, V2ActionRow } from "../components/V2ActionList";

export function V2LocalDevelopmentPage({ locale }: { locale: AppSettings["locale"] }) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const [runtime, setRuntime] = useState<LocalWebRuntimeSnapshot | null>(null);
  const [protocol, setProtocol] = useState<LocalWebProtocol>("https");
  const [busy, setBusy] = useState<"start" | "restart" | "stop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const load = useCallback(async () => {
    try {
      const next = await window.getgo.getLocalWebRuntime("web");
      if (!busyRef.current) {
        setRuntime(next);
        setProtocol(next.protocol ?? "https");
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(timer);
  }, [load]);
  const control = async (action: "start" | "restart" | "stop") => {
    setBusy(action);
    setError(null);
    try {
      setRuntime(action === "start"
        ? await window.getgo.startLocalWebRuntime("web", "development", protocol)
        : action === "restart"
          ? await window.getgo.restartLocalWebRuntime("web", "development", protocol)
          : await window.getgo.stopLocalWebRuntime("web"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(null); }
  };
  if (!runtime && !error) return <ui.PageLoading label={copy.loadingLocal} />;
  const online = runtime?.status === "online";
  return <section className="v2-job-page">
    <ui.PageHeader title={copy.localTitle} description={copy.localDescription} />
    {error && <ui.ErrorFrame message={error} />}
    <div className="v2-workflow-steps" aria-label={copy.localWorkflow}>
      {[copy.localStepStart, copy.localStepTest, copy.localStepChange, copy.localStepRetest].map((step, index) => <span key={step}><b>{index + 1}</b>{step}</span>)}
    </div>
    <V2ActionList>
      <V2ActionRow icon={<MonitorPlay />} title={copy.localRuntime} description={copy.localRuntimeDescription} details={[
          { label: copy.status, value: runtime?.status ?? copy.unknown },
          { label: copy.url, value: runtime?.url || "—" },
          { label: copy.hotUpdates, value: online && runtime?.managed ? copy.active : copy.inactive },
        ]} actions={<ui.ControlGroup>
          <ui.Select value={protocol} disabled={online || Boolean(busy)} options={[{ value: "https", label: "HTTPS" }, { value: "http", label: "HTTP" }]} onValueChange={(value) => setProtocol(value as LocalWebProtocol)} />
          {!online ? <ui.Button variant="solid" color="primary" icon={<Play />} loading={busy === "start"} onClick={() => void control("start")}>{copy.startLocal}</ui.Button> : <>
            <ui.Button icon={<ExternalLink />} onClick={() => runtime?.url && void window.getgo.openExternal(runtime.url)}>{copy.openLocal}</ui.Button>
            <ui.Button icon={<RefreshCw />} loading={busy === "restart"} onClick={() => void control("restart")}>{copy.restartLocal}</ui.Button>
            <ui.Button color="danger" icon={<Square />} loading={busy === "stop"} onClick={() => void control("stop")}>{copy.stopLocal}</ui.Button>
          </>}
        </ui.ControlGroup>} />
    </V2ActionList>
    <aside className="v2-workflow-guidance"><Sparkles aria-hidden="true" /><div><strong>{copy.aiChanges}</strong><span>{copy.aiChangesDescription}</span><p>{copy.hmrNote}</p></div></aside>
  </section>;
}
