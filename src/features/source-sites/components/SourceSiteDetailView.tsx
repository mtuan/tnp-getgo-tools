import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Download, FileInput, Pencil, RefreshCw, ScanText, Sparkles } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import { isFolderSite, type SourceSiteDetail, type SourceSiteFile } from "../domain/source-sites";
import { SourceSiteEditor } from "./SourceSiteEditor";
import { SourceFilePanel } from "./SourceFilePanel";
import { manualFactsKey, withManualFact, type ManualFact } from "../../topics/domain/contest-source-candidates";
import { convertible, downloadable, SourceFileActions, SourceSiteFilesTable } from "./SourceSiteFilesTable";
import { errorMessage } from "./error-message";
import { sourceSiteRoute, sourceSitesRoute } from "../domain/source-site-routes";
import * as ui from "../../../shared/ui";
import { readPreference, writePreference } from "../../../shared/ui/preferences";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** The preview panel's width is kept between visits; the table beside it keeps room for its file names. */
const panelWidthKey = "source-file-panel-width";
const panelMinWidth = 320;
const tableMinWidth = 640;

/** One source site: its files, their conversion into V3, rescan and edit. */
export function SourceSiteDetailView({ locale, siteId, selectedKey, onNavigate }: {
  locale: AppSettings["locale"]; siteId: string; selectedKey: string | null; onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const toast = ui.useToast();
  const [detail, setDetail] = useState<SourceSiteDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // The row shown in the preview panel is the route's ?file=, so a link opens it again.
  const setSelectedKey = (key: string | null) => onNavigate(sourceSiteRoute(siteId, key));
  const [panelWidth, setPanelWidth] = useState(() => readPreference(panelWidthKey, 460));
  const layout = useRef<HTMLDivElement>(null);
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
  // While a scan, download or conversion runs, watch the (cheap) jobs list and reload the site, which scans its
  // folder, only when a job moves on (progress, status), not on a timer.
  useEffect(() => {
    if (!busy) return;
    let last = "";
    const timer = window.setInterval(() => void window.getgo.getBackgroundJobs().then(snapshot => {
      const progress = snapshot.jobs.filter(job => ["queued", "running", "paused"].includes(job.status) || job.finishedAt && Date.now() - Date.parse(job.finishedAt) < 10_000)
        .map(job => `${job.id}:${job.status}:${job.completed ?? 0}`).join("|");
      if (progress !== last) { last = progress; void load(); }
    }, () => undefined), 2000);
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
  // Static only parses the PDF; with Dynamic it also generates and checks Dynamic versions (about three times as long).
  const startConvert = async (files: SourceSiteFile[], dynamic: boolean) => {
    // A PDF with several quizzes has a row per quiz; the import takes the file once.
    await window.getgo.startArchiveV3Import({ includeFiles: [...new Set(files.map(file => file.path))], aiProvider: "auto", dynamic });
    toast.show({ title: copy.convertStarted, description: copy.convertStartedDescription, job: true });
    await load();
  };
  const convert = async (dynamic: boolean) => {
    setStarting("convert");
    try { await startConvert(toConvert, dynamic); }
    catch (cause) { toast.show({ title: copy.convertFailed, description: errorMessage(cause), variant: "error" }); }
    finally { setStarting(null); }
  };
  // One row's Convert: the same import, for that file only.
  const [convertingRows, setConvertingRows] = useState<ReadonlySet<string>>(new Set());
  const convertFile = async (file: SourceSiteFile) => {
    setConvertingRows(current => new Set(current).add(file.key));
    try { await startConvert([file], false); }
    catch (cause) { toast.show({ title: copy.convertFailed, description: errorMessage(cause), variant: "error" }); }
    finally { setConvertingRows(current => { const next = new Set(current); next.delete(file.key); return next; }); }
  };
  const folder = Boolean(detail && isFolderSite(detail.site));
  const rescan = async () => {
    try {
      await window.getgo.rescanSourceSites([siteId]);
      // A local folder refreshes at once; a website scans in a job.
      if (folder) { toast.show({ title: copy.folderRefreshed }); await load(); return; }
      setDetail(current => current && { ...current, activity: "scanning" });
      toast.show({ title: copy.rescanQueued, description: copy.rescanQueuedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.rescanFailed, description: errorMessage(cause), variant: "error" }); }
  };
  const [reading, setReading] = useState(false);
  const readPdfs = async () => {
    setReading(true);
    try {
      await window.getgo.readSourceSitePdfs([siteId]);
      setDetail(current => current && { ...current, activity: current.activity ?? "reading" });
      toast.show({ title: copy.readPdfsQueued, description: copy.readPdfsQueuedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.readPdfsFailed, description: errorMessage(cause), variant: "error" }); }
    finally { setReading(false); }
  };
  // A fact changed in the table is saved at once (kept apart from what is read), then the site reloads. A typed-in
  // contest, grade, round or region is also kept for every file's dropdown, a grade, round or region under its contest.
  const sharedFacts = new Set<ManualFact>(["kind", "contest", "level"]);
  const setFact = async (file: SourceSiteFile, fact: ManualFact, value: string | null, custom: boolean) => {
    try {
      if (custom && value && fact !== "year") await window.getgo.addSourceFileValue(fact, fact === "contest" || fact === "kind" ? undefined : file.contest, value);
      if (file.pages && file.path && sharedFacts.has(fact)) {
        // One quiz of a PDF that holds several: the type, contest and grade are set for the whole PDF, so every quiz
        // of it takes them; a quiz's own value for that fact gives way. Its year, round and region are its own.
        await window.getgo.saveSourceFileFacts(file.path, withManualFact(file.manualParts?.whole, fact, value));
        const siblings = (detail?.files ?? []).filter(row => row.path === file.path && row.manualParts?.examKey);
        for (const row of new Map(siblings.map(item => [item.manualParts!.examKey!, item])).values()) {
          const own = row.manualParts!.exam;
          if (own?.[fact] === undefined && !(fact === "kind" && own?.type)) continue;
          await window.getgo.saveSourceFileFacts(row.manualParts!.examKey!, withManualFact(own, fact, null));
        }
      } else {
        const key = manualFactsKey({ ...(file.path ? { path: file.path } : {}), url: file.url, ...(file.pages ? { pages: file.pages } : {}) });
        // A quiz's own entry holds only its own facts, not those it takes from the whole PDF.
        await window.getgo.saveSourceFileFacts(key, withManualFact(file.pages ? file.manualParts?.exam : file.manual, fact, value));
      }
      await load();
    } catch (cause) { toast.show({ title: copy.factsSaveFailed, description: errorMessage(cause), variant: "error" }); }
  };
  const openFile = (file: SourceSiteFile) => {
    if (!file.path) return;
    if (file.extension !== "pdf") return void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined);
    window.getgo.openSourcePdf(file.path).catch(cause => toast.show({ title: copy.openFailed, description: errorMessage(cause), variant: "error" }));
  };

  const site = detail?.site;
  // While a job runs for this site, the actions button says which.
  const running = detail?.activity === "scanning" ? copy.scanning : detail?.activity === "downloading" || starting === "download" ? copy.downloading
    : detail?.activity === "reading" || reading ? copy.readingPdfs : convertingFiles || starting === "convert" ? copy.convertingNow : undefined;
  const selected = selectedKey ? detail?.files.find(file => file.key === selectedKey) : undefined;
  return <section className="v2-job-page source-sites-page">
    <ui.PageHeader title={site?.name ?? copy.title}
      titleAction={<ui.Button className="ui-page-header-folder" variant="icon" icon={<Pencil />} disabled={!site} aria-label={copy.editSite} title={copy.editSite}
        onClick={() => setEditing(true)} />}
      actions={<ui.ActionMenu label={running ?? copy.siteActions} triggerIcon={running ? <span className="ui-button-spinner" aria-hidden="true" /> : undefined}
        menuClassName="source-site-actions-menu" disabled={!site} items={[
          { id: "scan", label: folder ? copy.refreshFolder : copy.rescan, icon: RefreshCw, disabled: detail?.activity === "scanning", onSelect: () => void rescan() },
          ...(folder ? [] : [{ id: "download", label: copy.downloadSelected.replace("{count}", String(toDownload.length)), description: copy.downloadAllHelp, icon: Download,
            disabled: !toDownload.length || Boolean(starting) || detail?.activity === "downloading", onSelect: () => void download() }]),
          { id: "parse", label: copy.readPdfs, description: copy.readPdfsHelp, icon: ScanText, disabled: reading || detail?.activity === "reading", onSelect: () => void readPdfs() },
          { id: "separator", type: "separator" as const },
          { id: "convert-static", label: copy.convertStatic.replace("{count}", String(toConvert.length)), description: copy.convertStaticHelp, icon: FileInput,
            disabled: !toConvert.length || Boolean(starting) || convertingFiles, onSelect: () => void convert(false) },
          { id: "convert-dynamic", label: copy.convertDynamic.replace("{count}", String(toConvert.length)), description: copy.convertDynamicHelp, icon: Sparkles,
            disabled: !toConvert.length || Boolean(starting) || convertingFiles, onSelect: () => void convert(true) },
        ]} />} />
    <div ref={layout} className={`source-site-files-layout${selected ? " has-panel" : ""}`}
      style={selected ? { "--source-file-panel-width": `${panelWidth}px` } as CSSProperties : undefined}>
      {error ? <ui.ErrorFrame message={error} />
        : <SourceSiteFilesTable locale={locale} files={detail?.files ?? []} loading={!detail} compact={Boolean(selected)} converting={convertingRows}
          selectedKey={selected?.key} onSelectFile={file => setSelectedKey(file.key)} onOpenFile={openFile} onConvertFile={file => void convertFile(file)}
          vocabulary={detail?.vocabulary} indexSite={detail?.site.indexSite} onSetFact={(file, fact, value, custom) => void setFact(file, fact, value, custom)} onNavigate={onNavigate} />}
      {selected && <ui.ResizeHandle ariaLabel={copy.resizePreview} value={panelWidth} min={panelMinWidth}
      max={(layout.current?.clientWidth ?? 1200) - tableMinWidth} onChange={setPanelWidth} onCommit={width => writePreference(panelWidthKey, width)} />}
    {selected && <SourceFilePanel locale={locale} file={selected} onClose={() => setSelectedKey(null)}
      actions={<SourceFileActions locale={locale} file={selected} converting={convertingRows} onOpenFile={openFile} onConvertFile={file => void convertFile(file)} onNavigate={onNavigate} />} />}
    </div>
    {editing && site && <SourceSiteEditor locale={locale} site={site} onClose={() => setEditing(false)}
      onSaved={saved => { setDetail(current => current && { ...current, site: saved }); setEditing(false); }}
      onDeleted={() => { setEditing(false); onNavigate(sourceSitesRoute); }} />}
  </section>;
}
