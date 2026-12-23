import { Download, FileDown, FileText, FileX, Link2 } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceFileSearchItem, SourceFileSearchStatus } from "../domain/source-file-search";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const statusTones: Record<SourceFileSearchStatus, ui.StatusBadgeTone> = { downloaded: "success", found: "warning", failed: "danger", dead: "neutral" };
const statusOrder: SourceFileSearchStatus[] = ["downloaded", "found", "failed", "dead"];

/** The files of every source site that match the search on the Source sites page. */
export function SourceFileSearchResults({ locale, files, loading, downloading, siteRoute, onNavigate, onDownload }: {
  locale: AppSettings["locale"];
  files: SourceFileSearchItem[];
  loading: boolean;
  /** Keys of files whose download was just queued. */
  downloading: ReadonlySet<string>;
  siteRoute(siteId: string): string;
  onNavigate(route: string): void;
  onDownload(file: SourceFileSearchItem): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const statusLabel = (status: SourceFileSearchStatus) => copy[`searchStatus_${status}`];
  const openSite = (file: SourceFileSearchItem) => { if (file.sites[0]) onNavigate(siteRoute(file.sites[0].id)); };
  return <ui.DataTable rows={files} loading={loading} loadingLabel={copy.searchLoading} rowKey={file => file.key} ariaLabel={copy.searchResultsLabel}
    preferenceKey="source-file-search" emptyText={copy.searchNoResults} emptyDescription={copy.searchNoResultsDescription} emptyScope="section"
    onRowClick={openSite} defaultSort={{ key: "year", direction: "desc" }} columns={[
      { key: "file", title: copy.file, sortValue: file => file.label || file.name, render: file => <div className="v3-folder-entry">
        <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{file.status === "downloaded" ? <FileText /> : file.status === "failed" || file.status === "dead" ? <FileX /> : <FileDown />}</span>
        <div className="v3-folder-entry-copy"><strong title={file.label || file.name}>{file.label || file.name}</strong>
          <span title={file.path ? `sources/${file.path}` : file.url}>{file.path ? `sources/${file.path}` : file.url}</span></div>
      </div> },
      { key: "site", title: copy.site, width: 220, sortValue: file => file.sites[0]?.name ?? "", render: file => <span className="source-file-search-sites"
        onClick={event => event.stopPropagation()}>
        {file.sites.map(site => <ui.Button key={site.id} variant="text" title={copy.openSiteFiles} onClick={() => onNavigate(siteRoute(site.id))}>{site.name}</ui.Button>)}
      </span> },
      { key: "contest", title: copy.contest, width: 100, sortValue: file => file.contest ?? "", render: file => file.contest ?? "—" },
      { key: "year", title: copy.year, width: 80, sortValue: file => file.year ?? 0, render: file => file.year ?? "—" },
      { key: "level", title: copy.level, width: 120, sortValue: file => file.level ?? "", render: file => file.level ?? "—" },
      { key: "status", title: copy.status, width: 140, sortValue: file => statusOrder.indexOf(file.status), render: file =>
        <ui.StatusBadge tone={statusTones[file.status]} title={file.error}>{statusLabel(file.status)}</ui.StatusBadge> },
      { key: "actions", title: "", role: "actions", width: 136, align: "right", render: file => <div className="source-site-file-actions"
        onClick={event => event.stopPropagation()}>
        {file.status !== "downloaded" && file.sites[0] && <ui.TableActionButton variant="outline" icon={<Download />} loading={downloading.has(file.key)}
          disabled={downloading.has(file.key)} aria-label={copy.downloadFile} title={`${copy.downloadFile}: ${file.sites[0].name}`} onClick={() => onDownload(file)} />}
        {file.url && <ui.TableActionButton variant="outline" icon={<Link2 />} aria-label={copy.openSourceLink} title={`${copy.openSourceLink}: ${file.url}`}
          onClick={() => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined)} />}
        {file.path && file.extension === "pdf" && <ui.TableActionButton variant="outline" icon={<FileText />} aria-label={copy.openPdf} title={copy.openPdf}
          onClick={() => void window.getgo.openSourcePdf(file.path).catch(() => undefined)} />}
      </div> },
    ]} />;
}
