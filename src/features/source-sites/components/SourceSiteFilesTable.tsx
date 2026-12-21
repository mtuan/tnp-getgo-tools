import { ExternalLink, FileDown, FileInput, FileText, Link2, Pencil } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceFileStatus, SourceSiteFile, SourceSiteFileKind } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** What each type of file looks like. */
const kindTones: Record<SourceSiteFileKind, ui.StatusBadgeTone> = { quiz: "success", quizzes: "primary", answers: "info", practice: "warning", other: "neutral" };
export const sourceFileStatuses: SourceFileStatus[] = ["found", "converted", "converting", "failed", "ready", "covered", "not-convertible"];
/** Found files can be chosen for download; downloaded files that are not converted, for conversion. */
export const downloadable = (file: SourceSiteFile) => file.status === "found";
export const convertible = (file: SourceSiteFile) => file.status === "ready" || file.status === "failed";

/** A site's found and downloaded files: what each is (contest, year, level, round, type) and its actions. */
export function SourceSiteFilesTable({ locale, files, loading = false, compact = false, converting, selectedKey, onSelectFile, onOpenFile, onConvertFile, onEditFile, onNavigate }: {
  locale: AppSettings["locale"];
  files: SourceSiteFile[];
  /** While the site loads: the table's columns with skeleton rows. */
  loading?: boolean;
  /** Beside the preview panel: narrower columns and no actions (the panel shows the selected row's). */
  compact?: boolean;
  /** Keys of files whose own Convert was just started. */
  converting?: ReadonlySet<string>;
  /** The row shown in the preview panel. */
  selectedKey?: string;
  /** A row was clicked: show it in the preview panel. */
  onSelectFile(file: SourceSiteFile): void;
  onOpenFile(file: SourceSiteFile): void;
  /** Converts this one file into its V3 target. */
  onConvertFile?(file: SourceSiteFile): void;
  /** Opens the row's details (contest, year, grade, round, region, type) to edit by hand. */
  onEditFile?(file: SourceSiteFile): void;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
  // What the Round column shows, so its filter offers the same words.
  const roundOf = (file: SourceSiteFile) => file.kind === "other" ? undefined : file.round
    ?? (file.contest && (file.kind === "quiz" || file.kind === "quizzes") ? copy.mainRound : undefined);
  const kindOptions = (["quiz", "quizzes", "answers", "practice", "other"] as const).map(kind => ({ value: kind, label: copy[`fileType_${kind}`] }));

  return <div className="source-site-files">
    <ui.DataTable rows={files} loading={loading} loadingLabel={copy.loading} rowKey={file => file.key} ariaLabel={copy.filesLabel} preferenceKey="source-site-files"
      emptyText={copy.noFiles} emptyDescription={copy.noFilesDescription} filterEmptyText={copy.noMatches} filterAllLabel={copy.filterAll}
      emptyScope="section" onRowClick={file => onSelectFile(file)} selectedRowKey={selectedKey ?? ""} defaultSort={{ key: "year", direction: "desc" }} columns={[
        { key: "file", title: copy.file, filter: { type: "text", placeholder: copy.searchPlaceholder,
          value: file => `${file.path} ${file.label ?? ""} ${file.heading ?? ""} ${file.url}` }, sortValue: file => file.path || file.label || file.url, render: file => <div className="v3-folder-entry">
          <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{file.path ? <FileText /> : <FileDown />}</span>
          <div className="v3-folder-entry-copy"><strong>{file.path ? file.name : file.label || file.url}{file.pages && <small className="source-site-pages">{` · ${fill(copy.pages, { from: file.pages[0], to: file.pages[1] })}`}</small>}</strong>
            <span title={file.heading ?? file.url}>{file.heading ?? (file.path ? file.label || file.url : file.url)}</span></div>
        </div> },
        { key: "contest", title: copy.contest, width: compact ? 96 : 120, filter: { type: "multi-select", value: file => file.contest }, sortValue: file => file.contest ?? "", render: file => file.contest ?? "—" },
        { key: "year", title: copy.year, width: compact ? 96 : 100, filter: { type: "multi-select", value: file => file.year ? String(file.year) : undefined }, sortValue: file => file.year ?? 0, render: file => file.year ?? "—" },
        { key: "level", title: copy.level, width: compact ? 116 : 140, filter: { type: "multi-select", value: file => file.level }, sortValue: file => file.level ?? "", render: file => file.level ?? "—" },
        { key: "round", title: copy.round, width: compact ? 104 : 120, filter: { type: "multi-select", value: roundOf }, sortValue: file => roundOf(file) ?? "",
          render: file => file.round && file.kind !== "other" ? file.round : roundOf(file) ? <ui.CellText muted>{roundOf(file)}</ui.CellText> : "—" },
        { key: "kind", title: copy.fileType, width: compact ? 112 : 130, filter: { type: "multi-select", value: file => file.kind, options: kindOptions }, sortValue: file => file.kind ?? "", render: file => file.kind
          ? <ui.StatusBadge tone={kindTones[file.kind]}>{copy[`fileType_${file.kind}`]}</ui.StatusBadge> : "—" },
        ...(compact ? [] : [{ key: "actions", title: "", role: "actions" as const, width: 212, align: "right" as const, render: (file: SourceSiteFile) =>
          <SourceFileActions locale={locale} file={file} converting={converting} onOpenFile={onOpenFile} onConvertFile={onConvertFile} onEditFile={onEditFile} onNavigate={onNavigate} /> }]),
      ]} />
  </div>;
}

/** A file's actions: edit its details, convert it, open its link, its PDF or its quizzes. */
export function SourceFileActions({ locale, file, converting, onOpenFile, onConvertFile, onEditFile, onNavigate }: {
  locale: AppSettings["locale"];
  file: SourceSiteFile;
  converting?: ReadonlySet<string>;
  onOpenFile(file: SourceSiteFile): void;
  onConvertFile?(file: SourceSiteFile): void;
  onEditFile?(file: SourceSiteFile): void;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  return <div className="source-site-file-actions" onClick={event => event.stopPropagation()}>
    {onEditFile && <ui.TableActionButton variant={file.manual ? "primary" : "outline"} icon={<Pencil />} aria-label={copy.editFacts}
      title={file.manual ? copy.editFactsManual : copy.editFacts} onClick={() => onEditFile(file)} />}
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
  </div>;
}
