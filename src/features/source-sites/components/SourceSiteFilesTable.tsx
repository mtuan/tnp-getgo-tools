import { useMemo, useState } from "react";
import { ExternalLink, FileDown, FileInput, FileText, Link2 } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceFileStatus, SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const statusTones: Record<SourceFileStatus, ui.StatusBadgeTone> = {
  found: "warning", converted: "success", converting: "info", failed: "danger", ready: "primary", covered: "neutral", "not-convertible": "neutral",
};
export const sourceFileStatuses = Object.keys(statusTones) as SourceFileStatus[];
/** Found files can be chosen for download; downloaded files that are not converted, for conversion. */
export const downloadable = (file: SourceSiteFile) => file.status === "found";
export const convertible = (file: SourceSiteFile) => file.status === "ready" || file.status === "failed";

/** A site's found and downloaded files with their status, conversion target and actions. */
export function SourceSiteFilesTable({ locale, files, loading = false, converting, onOpenFile, onConvertFile, onNavigate }: {
  locale: AppSettings["locale"];
  files: SourceSiteFile[];
  /** While the site loads: the filters and the table's columns with skeleton rows. */
  loading?: boolean;
  /** Keys of files whose own Convert was just started. */
  converting?: ReadonlySet<string>;
  onOpenFile(file: SourceSiteFile): void;
  /** Converts this one file into its V3 target. */
  onConvertFile?(file: SourceSiteFile): void;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const [statuses, setStatuses] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
  const statusLabel = (status: SourceFileStatus) => copy[`status_${status}`];
  const search = query.trim().toLowerCase();
  const rows = useMemo(() => files.filter(file => (!statuses.length || statuses.includes(file.status))
    && (!search || `${file.path} ${file.label ?? ""} ${file.contest ?? ""} ${file.round ?? ""} ${file.heading ?? ""} ${file.target?.title ?? ""}`.toLowerCase().includes(search))), [files, statuses, search]);

  const filters: ui.FormSchema[] = [[
    { type: "multi-select", name: "statuses", label: copy.statusFilter, placeholder: copy.allStatuses,
      options: sourceFileStatuses.map(status => ({ value: status, label: statusLabel(status) })) },
    { type: "search", name: "query", label: copy.search, placeholder: copy.searchPlaceholder },
  ]];

  return <div className="source-site-files">
    <div className="source-site-files-toolbar">
      <ui.Form fields={filters} values={{ statuses, query }} autoFocus={false} onChange={(name, value) => {
        if (name === "statuses" && Array.isArray(value)) setStatuses(value.map(String));
        if (name === "query" && typeof value === "string") setQuery(value);
      }} />
    </div>
    <ui.DataTable rows={rows} loading={loading} loadingLabel={copy.loading} rowKey={file => file.key} ariaLabel={copy.filesLabel} preferenceKey="source-site-files"
      emptyText={files.length ? copy.noMatches : copy.noFiles} emptyDescription={files.length ? undefined : copy.noFilesDescription}
      emptyScope="section" onRowClick={onOpenFile} defaultSort={{ key: "year", direction: "desc" }} columns={[
        { key: "file", title: copy.file, sortValue: file => file.path || file.label || file.url, render: file => <div className="v3-folder-entry">
          <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{file.path ? <FileText /> : <FileDown />}</span>
          <div className="v3-folder-entry-copy"><strong>{file.path ? file.name : file.label || file.url}{file.pages && <small className="source-site-pages">{` · ${fill(copy.pages, { from: file.pages[0], to: file.pages[1] })}`}</small>}</strong>
            <span title={file.heading ?? file.url}>{file.heading ?? (file.path ? file.label || file.url : file.url)}</span></div>
        </div> },
        { key: "contest", title: copy.contest, width: 110, sortValue: file => file.contest ?? "", render: file => file.contest ?? "—" },
        { key: "year", title: copy.year, width: 80, sortValue: file => file.year ?? 0, render: file => file.year ?? "—" },
        { key: "level", title: copy.level, width: 140, sortValue: file => file.level ?? "", render: file => file.level ?? "—" },
        { key: "round", title: copy.round, width: 110, sortValue: file => file.round ?? "", render: file => file.round ?? (file.contest ? <ui.CellText muted>{copy.mainRound}</ui.CellText> : "—") },
        { key: "target", title: copy.target, sortValue: file => file.target?.title ?? "", render: file => file.target
          ? <span className="source-site-target"><strong title={file.target.title}>{file.target.title}</strong><ui.CellText lines={1} muted title={file.target.folder}>{file.target.folder ?? `${file.target.topicId}/${file.target.quizId}`}</ui.CellText></span>
          : <ui.CellText muted>{file.reason ?? "—"}</ui.CellText> },
        { key: "status", title: copy.status, width: 150, sortValue: file => sourceFileStatuses.indexOf(file.status), render: file =>
          <ui.StatusBadge tone={statusTones[file.status]} title={file.status === "converted" ? undefined : file.reason}>{statusLabel(file.status)}</ui.StatusBadge> },
        { key: "actions", title: "", role: "actions", width: 176, align: "right", render: file => <div className="source-site-file-actions"
          onClick={event => event.stopPropagation()}>
          {onConvertFile && convertible(file) && !file.pages && <ui.TableActionButton variant="outline" icon={<FileInput />} loading={converting?.has(file.key)}
            disabled={converting?.has(file.key)} aria-label={copy.convertFile}
            title={file.target?.folder ? copy.convertFileHelp.replace("{folder}", file.target.folder) : copy.convertFile} onClick={() => onConvertFile(file)} />}
          {file.url && <ui.TableActionButton variant="outline" icon={<Link2 />} aria-label={copy.openSourceLink} title={`${copy.openSourceLink}: ${file.url}`}
            onClick={() => void window.getgo.openSourceSiteUrl(file.url).catch(() => undefined)} />}
          {file.path && file.extension === "pdf" && <ui.TableActionButton variant="outline" icon={<FileText />} aria-label={copy.openPdf} title={copy.openPdf}
            onClick={() => onOpenFile(file)} />}
          {file.quizzes?.length === 1
            ? <ui.TableActionButton variant="outline" icon={<ExternalLink />} aria-label={copy.openQuiz} title={`${copy.openQuiz}: ${file.quizzes[0].title}`}
              onClick={() => onNavigate(file.quizzes![0].route)} />
            : file.quizzes?.length
              ? <ui.ActionMenu iconOnly compact label={copy.openQuiz} triggerIcon={<ExternalLink />} items={file.quizzes.map(quiz => ({
                id: `${quiz.topicId}/${quiz.quizId}`, label: quiz.title, description: `${quiz.topicId}/${quiz.quizId}`, icon: ExternalLink,
                onSelect: () => onNavigate(quiz.route),
              }))} />
              : file.route && <ui.TableActionButton variant="outline" icon={<ExternalLink />} aria-label={copy.openQuiz} title={copy.openQuiz}
                onClick={() => onNavigate(file.route!)} />}
        </div> },
      ]} />
  </div>;
}
