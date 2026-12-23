import type { ReactNode } from "react";
import { FileDown, FileInput, FileText, Link2, Table2 } from "lucide-react";
import * as ui from "../../../../shared/ui";
import { onSitePage, type SourceCandidateFile, type SourceFileFacts } from "../../domain/contest-source-candidates";
import { standardRoundName } from "../../domain/contest-rounds";
import { coverageCopy, errorText, fill, type CoverageCopy } from "./contest-coverage-copy";
import { sourceSiteRoute } from "../../../source-sites/domain/source-site-routes";

type Row = SourceCandidateFile & { facts: SourceFileFacts };

/** Open, link, download and (for a missing slot) convert actions for one source file. */
function FileActions({ file, copy, convert, onNavigate }: { file: Row; copy: CoverageCopy; convert?: { busy: boolean; title: string; run(): void }; onNavigate?(route: string): void }) {
  const toast = ui.useToast();
  const download = async () => {
    try {
      await window.getgo.downloadSourceSiteFiles(file.siteId, [file.url]);
      toast.show({ title: copy.downloadStarted, description: copy.downloadStartedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.downloadFailed, description: errorText(cause), variant: "error" }); }
  };
  const site = onSitePage(file);
  return <div className="source-site-file-actions" onClick={event => event.stopPropagation()}>
    {convert && <ui.TableActionButton variant="outline" icon={<FileInput />} loading={convert.busy} disabled={convert.busy}
      aria-label={copy.convert} title={convert.title} onClick={convert.run} />}
    {/* The file on its source site page, selected there, to set its facts. */}
    {/* A backup's file has no site page: an identical copy on a source site opens instead, else no button. */}
    {onNavigate && site && <ui.TableActionButton variant="outline" icon={<Table2 />} aria-label={copy.openInSite} title={`${copy.openInSite}: ${site.siteName}`}
      onClick={() => onNavigate(sourceSiteRoute(site.siteId, site.path ? `${site.path}${site.pages ? `#${site.pages[0]}-${site.pages[1]}` : ""}` : site.url))} />}
    {!file.path && file.url && <ui.TableActionButton variant="outline" icon={<FileDown />} aria-label={copy.download} title={copy.download}
      onClick={() => void download()} />}
    {file.url && <ui.TableActionButton variant="outline" icon={<Link2 />} aria-label={copy.openLink} title={`${copy.openLink}: ${file.url}`}
      onClick={() => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined)} />}
    {file.path && <ui.TableActionButton variant="outline" icon={<FileText />} aria-label={copy.openPdf} title={copy.openPdf}
      onClick={() => void window.getgo.openSourcePdf(file.path!).catch(cause => toast.show({ title: copy.openPdf, description: errorText(cause), variant: "error" }))} />}
  </div>;
}

/**
 * Source files with what was read from them (year, level, region) and a status column of the caller's choice.
 * `convert` adds a Convert action to the rows it returns one for.
 */
export function V3CoverageSourceFiles<T extends Row>({ rows, copy, ariaLabel, emptyText, status, convert, onNavigate }: {
  rows: T[]; copy: CoverageCopy; ariaLabel: string; emptyText: string;
  status: { title: string; sortValue(row: T): string; render(row: T): ReactNode };
  convert?(row: T): { busy: boolean; title: string; run(): void } | undefined;
  /** Adds "show in its source site" to every row. */
  onNavigate?(route: string): void;
}) {
  const name = (file: Row) => (file.path ?? file.url).split("/").pop() ?? file.url;
  // One exam of a compilation: its pages and heading under the file name.
  const part = (file: Row) => file.pages ? `${fill(copy.pages, { from: file.pages[0], to: file.pages[1] })}${file.heading ? ` · ${file.heading}` : ""}` : "";
  return <ui.DataTable<T> rows={rows} rowKey={file => `${file.path ?? file.url}#${file.pages?.join("-") ?? ""}`} ariaLabel={ariaLabel} emptyText={emptyText} emptyScope="section"
    preferenceKey="contest-coverage-source-files" columns={[
      { key: "file", title: copy.file, sortValue: name, render: file => <div className="v3-folder-entry-copy contest-coverage-file">
        <strong title={file.path ?? file.url}>{name(file)}</strong>
        {file.pages && <span className="contest-coverage-file-part" title={file.heading}>{part(file)}</span>}
        <ui.CellText lines={1} muted title={file.label}>{file.siteName}</ui.CellText>
      </div> },
      { key: "year", title: copy.year, width: 72, sortValue: file => file.facts.year ?? 0, render: file => file.facts.year ?? "—" },
      { key: "level", title: copy.level, width: 100, sortValue: file => file.facts.level ?? "", render: file => file.facts.level ?? "—" },
      { key: "region", title: copy.region, width: 90, sortValue: file => file.facts.region ?? "", render: file => file.facts.region ?? "—" },
      { key: "round", title: copy.round, width: 90, sortValue: file => file.facts.round ?? "", render: file => file.facts.paperRound ?? standardRoundName(file.facts.contest, file.facts.round ?? "", copy === coverageCopy("vi") ? "vi" : "en") ?? "—" },
      { key: "kind", title: copy.kindColumn, width: 110, sortValue: file => file.facts.kind, render: file => copy.kind[file.facts.kind] },
      { key: "status", title: status.title, width: 190, sortValue: status.sortValue, render: status.render },
      { key: "actions", title: "", role: "actions", width: onNavigate ? 184 : 150, align: "right", render: file => <FileActions file={file} copy={copy} convert={convert?.(file)} onNavigate={onNavigate} /> },
    ]} />;
}
