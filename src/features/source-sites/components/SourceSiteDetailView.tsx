import { useCallback, useEffect, useState } from "react";
import { Download, FileInput, Pencil, RefreshCw } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceSiteDetail, SourceSiteFile } from "../domain/source-sites";
import { SourceSiteEditor } from "./SourceSiteEditor";
import { convertible, downloadable, SourceSiteFilesTable } from "./SourceSiteFilesTable";
import { errorMessage } from "./error-message";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const sourceSitesRoute = "/v2/topics/source-sites";

/** One source site: its files, their conversion into V3, rescan and edit. */
export function SourceSiteDetailView({ locale, siteId, onNavigate }: { locale: AppSettings["locale"]; siteId: string; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const toast = ui.useToast();
  const [detail, setDetail] = useState<SourceSiteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState<"download" | "convert" | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await window.getgo.getSourceSite(siteId);
      setDetail(next);
      setError(null);
    } catch (cause) { setError(`${copy.loadFailed} ${errorMessage(cause)}`); }
  }, [copy.loadFailed, siteId]);
  useEffect(() => { void load(); }, [load]);
  const convertingFiles = Boolean(detail?.files.some(file => file.status === "converting"));
  const busy = Boolean(detail?.activity || convertingFiles);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [busy, load]);

  // Download takes every found file not downloaded yet; Convert every downloaded file not converted yet.
  const toDownload = (detail?.files ?? []).filter(downloadable);
  const toConvert = (detail?.files ?? []).filter(convertible);
  const download = async () => {
    setStarting("download");
    try {
      await window.getgo.downloadSourceSiteFiles(siteId, toDownload.map(file => file.url));
      setDetail(current => current && { ...current, activity: current.activity ?? "downloading" });
      toast.show({ title: copy.downloadQueued, description: copy.downloadQueuedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.downloadFailed, description: errorMessage(cause), variant: "error" }); }
    finally { setStarting(null); }
  };
  const convert = async () => {
    setStarting("convert");
    try {
      await window.getgo.startArchiveV3Import({ includeFiles: toConvert.map(file => file.path), aiProvider: "auto" });
      toast.show({ title: copy.convertStarted, description: copy.convertStartedDescription, job: true });
      await load();
    } catch (cause) { toast.show({ title: copy.convertFailed, description: errorMessage(cause), variant: "error" }); }
    finally { setStarting(null); }
  };
  const rescan = async () => {
    try {
      await window.getgo.rescanSourceSites([siteId]);
      setDetail(current => current && { ...current, activity: "scanning" });
      toast.show({ title: copy.rescanQueued, description: copy.rescanQueuedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.rescanFailed, description: errorMessage(cause), variant: "error" }); }
  };
  const openFile = (file: SourceSiteFile) => {
    if (!file.path) return;
    if (file.extension !== "pdf") return void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined);
    window.getgo.openSourcePdf(file.path).catch(cause => toast.show({ title: copy.openFailed, description: errorMessage(cause), variant: "error" }));
  };

  const site = detail?.site;
  return <section className="v2-job-page source-sites-page">
    <ui.PageHeader title={site?.name ?? copy.title}
      actions={<>
        <ui.Button icon={<Pencil />} disabled={!site} onClick={() => setEditing(true)}>{copy.edit}</ui.Button>
        <ui.Button icon={<RefreshCw />} loading={detail?.activity === "scanning"} disabled={!site} onClick={() => void rescan()}>
          {detail?.activity === "scanning" ? copy.scanning : copy.rescan}</ui.Button>
        <ui.Button icon={<Download />} loading={detail?.activity === "downloading" || starting === "download"}
          disabled={!toDownload.length || Boolean(starting)} title={copy.downloadAllHelp} onClick={() => void download()}>
          {detail?.activity === "downloading" ? copy.downloading : copy.downloadSelected.replace("{count}", String(toDownload.length))}
        </ui.Button>
        <ui.Button variant="solid" icon={<FileInput />} loading={convertingFiles || starting === "convert"}
          disabled={!toConvert.length || Boolean(starting)} title={copy.convertAllHelp} onClick={() => void convert()}>
          {convertingFiles ? copy.convertingNow : copy.convertSelected.replace("{count}", String(toConvert.length))}
        </ui.Button>
      </>} />
    {error ? <ui.ErrorFrame message={error} />
      : !detail ? <ui.PageLoading label={copy.loading} />
      : <SourceSiteFilesTable locale={locale} files={detail.files} onOpenFile={openFile} onNavigate={onNavigate} />}
    {editing && site && <SourceSiteEditor locale={locale} site={site} onClose={() => setEditing(false)}
      onSaved={saved => { setDetail(current => current && { ...current, site: saved }); setEditing(false); }}
      onDeleted={() => { setEditing(false); onNavigate(sourceSitesRoute); }} />}
  </section>;
}
