import { useCallback, useEffect, useState } from "react";
import { FileInput, FileText, Folder, FolderOpen } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourcePdfEntry, SourcePdfFolderListing } from "../domain/source-pdf-browser";
import { ArchiveImportDialog } from "../components/ArchiveImportDialog";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export const sourcePdfsRoute = "/v2/topics/source-pdfs";

/** The sources/-relative folder of a /v2/topics/source-pdfs/... route. */
export function sourcePdfFolderFromRoute(route: string): string {
  const pathname = new URL(route, "app://getgo").pathname;
  if (!pathname.startsWith(sourcePdfsRoute)) return "";
  return pathname.slice(sourcePdfsRoute.length).split("/").filter(Boolean).map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  }).join("/");
}

export const sourcePdfFolderRoute = (folder: string) =>
  folder ? `${sourcePdfsRoute}/${folder.split("/").map(encodeURIComponent).join("/")}` : sourcePdfsRoute;

function formatBytes(bytes: number, locale: AppSettings["locale"]) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

/** Browses the quiz repository's sources/ folder and starts imports of its PDFs into V3. */
export function SourcePdfsPage({ locale, route, onNavigate }: {
  locale: AppSettings["locale"];
  route: string;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourcePdfs;
  const toast = ui.useToast();
  const folder = sourcePdfFolderFromRoute(route);
  const [listing, setListing] = useState<SourcePdfFolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => {
    setListing(null);
    setError(null);
    window.getgo.listSourcePdfFolder(folder).then(setListing).catch(cause => {
      const message = cause instanceof Error ? cause.message : String(cause);
      // A repository without sources/ yet is an empty state, not an error.
      if (!folder && /ENOENT/.test(message)) setListing({ path: "", entries: [] });
      else setError(`${copy.loadFailed} ${message}`);
    });
  }, [copy.loadFailed, folder]);
  useEffect(load, [load]);

  const open = (entry: SourcePdfEntry) => {
    if (entry.kind === "folder") return onNavigate(sourcePdfFolderRoute(entry.path));
    window.getgo.openSourcePdf(entry.path).catch(cause => toast.show({
      title: copy.openFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error",
    }));
  };
  const details = (entry: SourcePdfEntry) => [entry.level, entry.site, entry.year].filter(Boolean).join(" · ") || "—";

  return <section className="v2-job-page source-pdfs-page">
    <ui.PageHeader title={folder ? folder.split("/").at(-1) : copy.title}
      actions={<ui.Button variant="solid" icon={<FileInput />} disabled={!listing?.entries.length} onClick={() => setImporting(true)}>{copy.importToV3}</ui.Button>} />
    {/* While the folder loads, the table keeps its columns with skeleton rows. */}
    {error ? <ui.ErrorFrame message={error} />
      : listing && !listing.entries.length ? <ui.EmptyState icon={<FolderOpen />} title={folder ? copy.empty : copy.missing}
        description={folder ? copy.emptyDescription : copy.missingDescription} />
      : <ui.DataTable rows={listing?.entries ?? []} loading={!listing} loadingLabel={copy.loading} rowKey={entry => `${entry.kind}:${entry.path}`} ariaLabel={copy.folderContents}
        emptyText={copy.empty} onRowClick={open} columns={[
          { key: "name", title: copy.name, render: entry => <div className="v3-folder-entry">
            <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{entry.kind === "folder" ? <Folder /> : <FileText />}</span>
            <div className="v3-folder-entry-copy"><strong>{entry.name}</strong>
              <span>{entry.kind === "folder" ? copy.pdfCount.replace("{count}", String(entry.fileCount ?? 0)) : details(entry)}</span></div>
          </div> },
          { key: "type", title: copy.type, width: 120, render: entry => entry.kind === "folder" ? copy.folder : copy.file },
          { key: "size", title: copy.size, width: 120, align: "right", render: entry =>
            entry.kind === "file" && entry.bytes !== undefined ? formatBytes(entry.bytes, locale) : copy.pdfCount.replace("{count}", String(entry.fileCount ?? 0)) },
        ]} />}
    {importing && <ArchiveImportDialog locale={locale} initialFolder={folder} onClose={() => setImporting(false)} onStarted={() => {
      setImporting(false);
      toast.show({ title: copy.started, description: copy.startedDescription, job: true });
    }} />}
  </section>;
}
