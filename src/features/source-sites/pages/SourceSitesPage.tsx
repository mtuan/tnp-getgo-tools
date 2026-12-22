import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ExternalLink, FolderOpen, Globe2, Pencil, Plus, RefreshCw, ScanText, Trash2 } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import { isFolderSite, type SourceSite, type SourceSiteActivity, type SourceSiteOverview } from "../domain/source-sites";
import { SourceSiteEditor } from "../components/SourceSiteEditor";
import { SourceSiteDetailView } from "../components/SourceSiteDetailView";
import { errorMessage } from "../components/error-message";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export { sourceSitesRoute } from "../domain/source-site-routes";
import { sourceSitesRoute, sourceSiteFileFromRoute } from "../domain/source-site-routes";

/** The site id of a /v2/topics/source-sites/<id> route, or "" for the list. */
export function sourceSiteIdFromRoute(route: string): string {
  const pathname = new URL(route, "app://getgo").pathname;
  const id = pathname.startsWith(`${sourceSitesRoute}/`) ? pathname.slice(sourceSitesRoute.length + 1).split("/")[0] : "";
  try { return decodeURIComponent(id); } catch { return id; }
}

export function formatDate(value: string | undefined, locale: AppSettings["locale"]) {
  return value ? new Date(value).toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { dateStyle: "medium", timeStyle: "short" }) : "";
}

/** Source sites: rescan them for new papers, edit the list, and open a site to convert its files. */
export function SourceSitesPage({ locale, route, onNavigate }: { locale: AppSettings["locale"]; route: string; onNavigate(route: string): void }) {
  const siteId = sourceSiteIdFromRoute(route);
  if (siteId) return <SourceSiteDetailView key={siteId} locale={locale} siteId={siteId} selectedKey={sourceSiteFileFromRoute(route)} onNavigate={onNavigate} />;
  return <SourceSiteList locale={locale} onNavigate={onNavigate} />;
}

function SourceSiteList({ locale, onNavigate }: { locale: AppSettings["locale"]; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const toast = ui.useToast();
  const [sites, setSites] = useState<SourceSiteOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<Record<string, SourceSiteActivity>>({});
  const [editor, setEditor] = useState<{ site: SourceSite | null } | null>(null);
  // The site whose removal is being confirmed from its row menu.
  const [removing, setRemoving] = useState<{ site: SourceSite; busy: boolean; error: string | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await window.getgo.listSourceSites();
      setSites(list.sites);
      setActivity(list.activity);
      setError(null);
    } catch (cause) { setError(`${copy.loadFailed} ${errorMessage(cause)}`); }
  }, [copy.loadFailed]);
  useEffect(() => { void load(); }, [load]);
  // While a rescan runs, watch the (cheap) jobs list and reload the sites, which scans their folders, once the
  // scan jobs finish, so new files and the last-scan summary show up. Never re-read the sites on a timer.
  useEffect(() => {
    if (!Object.keys(activity).length) return;
    const timer = window.setInterval(() => void window.getgo.getBackgroundJobs().then(snapshot => {
      if (!snapshot.jobs.some(job => job.kind === "source-pdf-sync" && ["queued", "running", "paused"].includes(job.status))) void load();
    }, () => undefined), 2000);
    return () => window.clearInterval(timer);
  }, [load, activity]);

  const rescan = async (targets: SourceSite[]) => {
    try {
      await window.getgo.rescanSourceSites(targets.map(site => site.id));
      // Local folders refresh at once; websites scan in a job.
      const web = targets.filter(site => !isFolderSite(site));
      setActivity(current => ({ ...current, ...Object.fromEntries(web.map(site => [site.id, "scanning" as const])) }));
      if (web.length) toast.show({ title: copy.rescanQueued, description: copy.rescanQueuedDescription, job: true });
      else toast.show({ title: copy.folderRefreshed });
      if (web.length < targets.length) await load();
    } catch (cause) { toast.show({ title: copy.rescanFailed, description: errorMessage(cause), variant: "error" }); }
  };

  // Reads every downloaded PDF of every site in a job: titles, each quiz's heading, and the quizzes of a multi-quiz PDF.
  const readPdfs = async () => {
    try {
      await window.getgo.readSourceSitePdfs();
      setActivity(current => ({ ...current, "*": "reading" }));
      toast.show({ title: copy.readPdfsQueued, description: copy.readPdfsQueuedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.readPdfsFailed, description: errorMessage(cause), variant: "error" }); }
  };

  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (!removing || removing.busy) return;
    setRemoving({ ...removing, busy: true, error: null });
    try {
      const id = await window.getgo.deleteSourceSite(removing.site.id);
      setSites(current => (current ?? []).filter(item => item.site.id !== id));
      setRemoving(null);
    } catch (cause) { setRemoving(current => current && { ...current, busy: false, error: `${copy.deleteFailed} ${errorMessage(cause)}` }); }
  };

  const lastScan = (site: SourceSite) => {
    if (activity[site.id]) return <ui.StatusBadge tone="info">{activity[site.id] === "scanning" ? copy.scanning : activity[site.id] === "reading" ? copy.readingPdfs : copy.downloading}</ui.StatusBadge>;
    if (!site.lastScan) return copy.never;
    const summary = site.lastScan;
    if (isFolderSite(site)) return <span className="source-site-target">
      <strong>{formatDate(summary.at, locale)}</strong><span>{copy.folderSummary.replace("{found}", String(summary.found))}</span>
    </span>;
    return <span className="source-site-target">
      <strong>{formatDate(summary.at, locale)}</strong>
      <span title={summary.error}>{summary.error ? `${copy.scanFailed}: ${summary.error}` : copy.lastScanSummary
        .replace("{found}", String(summary.found)).replace("{notDownloaded}", String(summary.notDownloaded ?? 0))}</span>
    </span>;
  };

  return <section className="v2-job-page source-sites-page">
    <ui.PageHeader title={copy.title} actions={<>
      <ui.Button icon={<RefreshCw />} disabled={!sites?.length} onClick={() => sites && void rescan(sites.map(item => item.site))}>{copy.rescanAll}</ui.Button>
      <ui.Button icon={<ScanText />} disabled={!sites?.length} title={copy.readPdfsHelp} onClick={() => void readPdfs()}>{copy.readAllPdfs}</ui.Button>
      <ui.Button variant="solid" icon={<Plus />} onClick={() => setEditor({ site: null })}>{copy.addSite}</ui.Button>
    </>} />
    {/* While the sites load, the table keeps its columns with skeleton rows. */}
    {error ? <ui.ErrorFrame message={error} />
      : <ui.DataTable rows={sites ?? []} loading={!sites} loadingLabel={copy.loading} rowKey={item => item.site.id} ariaLabel={copy.sitesLabel} emptyText={copy.noSites} emptyDescription={copy.noSitesDescription}
        onRowClick={item => onNavigate(`${sourceSitesRoute}/${encodeURIComponent(item.site.id)}`)} columns={[
          { key: "site", title: copy.site, sortValue: item => item.site.name, render: item => <div className="v3-folder-entry">
            <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{isFolderSite(item.site) ? <FolderOpen /> : <Globe2 />}</span>
            <div className="v3-folder-entry-copy"><strong>{item.site.name}</strong><span title={item.site.notes}>
              {isFolderSite(item.site) ? `${copy.localFolder} · sources/${item.site.folder}` : item.site.url}</span></div>
          </div> },
          { key: "total", title: copy.total, width: 110, align: "right", sortValue: item => item.found + item.files, render: item => item.found + item.files },
          { key: "files", title: copy.files, width: 140, align: "right", sortValue: item => item.files, render: item => item.files },
          { key: "converted", title: copy.converted, width: 130, align: "right", sortValue: item => item.converted, render: item => item.converted },
          { key: "ready", title: copy.ready, width: 100, align: "right", sortValue: item => item.ready, render: item => item.ready },
          { key: "lastScan", title: copy.lastScan, width: 260, sortValue: item => item.site.lastScan?.at ?? "", render: item => lastScan(item.site) },
          { key: "actions", title: "", role: "actions", width: 56, align: "right", render: item => <ui.ActionMenu label={copy.site} iconOnly compact items={[
            { id: "rescan", label: isFolderSite(item.site) ? copy.refreshFolder : copy.rescan, icon: RefreshCw, onSelect: () => void rescan([item.site]) },
            { id: "edit", label: copy.edit, icon: Pencil, onSelect: () => setEditor({ site: item.site }) },
            ...(isFolderSite(item.site) ? [] : [{ id: "open", label: copy.openSite, icon: ExternalLink, onSelect: () => void window.getgo.openSourceSiteUrl(item.site.url) }]),
            { id: "delete", label: copy.delete, icon: Trash2, color: "danger" as const, onSelect: () => setRemoving({ site: item.site, busy: false, error: null }) },
          ]} /> },
        ]} />}
    {removing && <ui.DialogFrame presentation="modal" title={copy.deleteTitle.replace("{name}", removing.site.name)} description={copy.deleteConfirm}
      busy={removing.busy} error={removing.error} submitLabel={copy.deleteConfirmLabel} submitColor="danger" cancelLabel={copy.cancel} processingLabel={copy.removing}
      onClose={() => setRemoving(null)} onSubmit={event => void remove(event)}>{null}</ui.DialogFrame>}
    {editor && <SourceSiteEditor locale={locale} site={editor.site} onClose={() => setEditor(null)}
      onSaved={saved => {
        // A new website is scanned right away: adding it is asking Tools to find its files.
        const added = !sites?.some(item => item.site.id === saved.id);
        if (added && !isFolderSite(saved)) void rescan([saved]);
        setSites(current => {
          const list = current ?? [];
          const existing = list.find(item => item.site.id === saved.id);
          return existing ? list.map(item => item.site.id === saved.id ? { ...item, site: saved } : item)
            : [...list, { site: saved, found: 0, files: 0, converted: 0, ready: 0 }];
        });
        setEditor(null);
      }}
      onDeleted={id => { setSites(current => (current ?? []).filter(item => item.site.id !== id)); setEditor(null); }} />}
  </section>;
}
