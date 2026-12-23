import { pendingKey, type PendingFacts } from "./useFactSaves";
import { useCallback, useMemo, useState } from "react";
import { Download, ExternalLink, FileInput, FileText, Link2 } from "lucide-react";
import type { ManualFact, SourceFileKind } from "../../topics/domain/contest-source-candidates";
import { emptyVocabulary, factChoices, type SourceFileVocabulary } from "../domain/source-file-vocabulary";
import { standardRoundName } from "../../topics/domain/contest-rounds";
import { SourceFileFactCell } from "./SourceFileFactCell";
import type { AppSettings } from "../../../shared/domain/models";
import type { SourceFileStatus, SourceSiteFile, SourceSiteFileKind } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** What each type of file looks like. */
const kindTones: Record<SourceSiteFileKind, ui.StatusBadgeTone> = { quiz: "success", quizzes: "primary", answers: "info", practice: "warning", other: "neutral" };
/** The catalog's kind for each type the table shows. */
const siteKinds: Record<SourceSiteFileKind, SourceFileKind> = { quiz: "paper", quizzes: "compilation", answers: "answers", practice: "practice", other: "other" };
export const sourceFileStatuses: SourceFileStatus[] = ["found", "dead-link", "converted", "converting", "failed", "ready", "covered", "not-convertible"];
/** Found files can be chosen for download; downloaded files that are not converted, for conversion. */
export const downloadable = (file: SourceSiteFile) => file.status === "found";
export const convertible = (file: SourceSiteFile) => file.status === "ready" || file.status === "failed";

/** A site's found and downloaded files: what each is (contest, year, level, round, region, type), editable in place, and its actions. */
export function SourceSiteFilesTable({ locale, files, loading = false, compact = false, converting, selectedKey, onSelectFile, onOpenFile, onConvertFile, onRetryFile, onSetFact, pendingFacts, vocabulary, indexSite, onNavigate }: {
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
  /** Downloads one file whose link no longer worked once more. */
  onRetryFile?(file: SourceSiteFile): void;
  /** Sets one fact (contest, year, grade, round, region, type) by hand; "" takes it back to what is read. */
  onSetFact?(file: SourceSiteFile, fact: ManualFact, value: string | null, custom: boolean): void;
  /** Values picked and still being saved: shown in place of the row's. */
  pendingFacts?: PendingFacts;
  /** Values added by hand, offered in the dropdowns. */
  vocabulary?: SourceFileVocabulary;
  /** The site's name in stored file names ("other-codemath-vn-2-…"), left out when showing them. */
  indexSite?: string;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
  // What the Round column shows, so its filter offers the same words.
  // The round a row shows: its own, or the main round when that was set by hand. A file with none shows "—".
  const roundLabel = (contest: string | undefined, round: string) => standardRoundName(contest, round, locale === "vi" ? "vi" : "en") ?? copy.mainRound;
  const roundOf = (file: SourceSiteFile) => file.round ? roundLabel(file.contest, file.round) : file.manual?.round === "main" ? roundLabel(file.contest, "") : undefined;
  // A stored file's name without what Tools put before it ("other-codemath-vn-2-"); a found file's link text.
  const displayName = (file: SourceSiteFile) => {
    if (!file.path) return file.label || file.url;
    const prefix = indexSite ? `other-${indexSite}-` : "";
    return prefix && file.name.startsWith(prefix) ? file.name.slice(prefix.length) : file.name;
  };
  // The link text the site showed, when it says more than the name ("Tải về (mở tab mới)" says nothing).
  const subtitle = (file: SourceSiteFile) => {
    const label = file.label?.trim();
    const plain = (text: string) => text.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "");
    return !file.path ? file.url : label && plain(label) !== plain(displayName(file)) && !/^(tải về|download|tại đây|here)\b/i.test(label) ? label : undefined;
  };
  const kindOptions = (["quiz", "quizzes", "answers", "practice", "other"] as const).map(kind => ({ value: kind, label: copy[`fileType_${kind}`] }));
  // The Type cell picks among the catalog's kinds (paper, compilation, …), labelled as the column shows them.
  const kindChoices = kindOptions.map(option => ({ value: siteKinds[option.value], label: option.label }));
  const roundValue = (file: SourceSiteFile) => file.round ?? (file.manual?.round === "main" ? "main" : "");
  const anyText = (text: string) => text.length <= 40;
  // Each editable column offers the values the site's files already have.
  // Each dropdown offers the values the files have and those added by hand; grades, rounds and regions by contest.
  const choices = useMemo(() => factChoices(files, vocabulary ?? emptyVocabulary()), [files, vocabulary]);
  const listed = (values: string[]) => values.map(value => ({ value, label: value }));
  // A column filtered by a value keeps its dropdowns, read-only, so a filtered row is not changed by accident.
  const [filtered, setFiltered] = useState<ReadonlySet<string>>(new Set());
  const onFiltersChange = useCallback((values: ui.DataTableFilterValues) => setFiltered(new Set(Object.entries(values)
    .filter(([, value]) => Array.isArray(value) ? value.length > 0 : Boolean(value)).map(([key]) => key))), []);
  const cell = (file: SourceSiteFile, fact: ManualFact, value: string, options: ui.SelectOption[], extra: { allowCustom?(text: string): boolean }) =>
    onSetFact ? <SourceFileFactCell file={file} fact={fact} value={pendingFacts?.[pendingKey(file, fact)] ?? value} options={options} copy={copy} onChange={onSetFact} readOnly={filtered.has(fact)} {...extra} />
      : options.find(option => option.value === value)?.label || value || "—";

  // What every row's cells draw from; a row's own pending picks and Convert state are its row version. A click or a pick
  // then draws again only the rows it changes, not every row of a long site.
  const columnsVersion = useMemo(() => ({}), [locale, compact, filtered, choices, Boolean(onSetFact), Boolean(onConvertFile), indexSite]);
  const rowVersion = (file: SourceSiteFile) => `${converting?.has(file.key) ? 1 : 0}|${(["kind", "contest", "level", "year", "round", "region"] as const)
    .map(fact => pendingFacts?.[pendingKey(file, fact)] ?? "\u0000").join("|")}`;

  return <div className="source-site-files">
    <ui.DataTable rows={files} columnsVersion={columnsVersion} rowVersion={rowVersion} loading={loading} rememberFilters={false} onFiltersChange={onFiltersChange} groupToggleLabel={copy.showQuizzes} rowGroup={{
      // The quizzes of one PDF stay together under a row naming the PDF.
      key: file => file.pages ? file.path : undefined,
      header: quizzes => <div className="source-site-file-group"><strong title={quizzes[0].path}>{displayName(quizzes[0])}</strong>
        <ui.StatusBadge tone="primary">{fill(copy.quizCount, { count: quizzes.length })}</ui.StatusBadge>
        {subtitle(quizzes[0]) && <span>{subtitle(quizzes[0])}</span>}</div>,
    }} loadingLabel={copy.loading} rowKey={file => file.key} ariaLabel={copy.filesLabel} preferenceKey="source-site-files"
      emptyText={copy.noFiles} emptyDescription={copy.noFilesDescription} filterEmptyText={copy.noMatches} filterAllLabel={copy.filterAll}
      emptyScope="section" onRowClick={file => onSelectFile(file)} selectedRowKey={selectedKey ?? ""} defaultSort={{ key: "year", direction: "desc" }} columns={[
        { key: "file", title: copy.file, filter: { type: "text", placeholder: copy.searchPlaceholder,
          value: file => `${file.path} ${file.label ?? ""} ${file.heading ?? ""} ${file.url}` }, sortValue: file => file.path || file.label || file.url, render: file => file.pages
          // One quiz of a PDF that holds several, under the PDF's row: its heading and pages.
          ? <div className="v3-folder-entry"><div className="v3-folder-entry-copy"><strong title={file.heading}>{file.heading ?? file.name}</strong>
            <span>{fill(copy.pages, { from: file.pages[0], to: file.pages[1] })}</span></div></div>
          : <div className="v3-folder-entry"><div className="v3-folder-entry-copy"><strong title={file.path || file.url}>{displayName(file)}</strong>
            {file.status === "dead-link" && <ui.StatusBadge tone="neutral" title={file.reason}>{copy["status_dead-link"]}</ui.StatusBadge>}
            {subtitle(file) && <span title={subtitle(file)}>{subtitle(file)}</span>}</div></div> },
        { key: "kind", title: copy.fileType, width: compact ? 120 : 136, filter: { type: "multi-select", value: file => file.customType ?? file.kind,
          options: [...kindOptions, ...listed(choices.types)] }, sortValue: file => file.customType ?? file.kind ?? "",
          render: file => onSetFact ? cell(file, "kind", file.customType ?? (file.kind ? siteKinds[file.kind] : ""), [...kindChoices, ...listed(choices.types)], { allowCustom: anyText })
            : file.kind ? <ui.StatusBadge tone={kindTones[file.kind]}>{copy[`fileType_${file.kind}`]}</ui.StatusBadge> : "—" },
        { key: "contest", title: copy.contest, width: compact ? 104 : 120, filter: { type: "multi-select", value: file => file.contest }, sortValue: file => file.contest ?? "",
          render: file => cell(file, "contest", file.contest ?? "", listed(choices.contests), { allowCustom: text => /^[\p{L}\p{N} ._-]{1,40}$/u.test(text) }) },
        { key: "level", title: copy.level, width: compact ? 116 : 140, filter: { type: "multi-select", value: file => file.level }, sortValue: file => file.level ?? "",
          render: file => cell(file, "level", file.level ?? "", listed(choices.levels(file.contest)), { allowCustom: anyText }) },
        { key: "year", title: copy.year, width: 116, filter: { type: "multi-select", value: file => file.year ? String(file.year) : undefined }, sortValue: file => file.year ?? 0,
          render: file => cell(file, "year", file.year ? String(file.year) : "", listed(choices.years), { allowCustom: text => /^(19|20)\d\d$/.test(text) }) },
        { key: "round", title: copy.round, width: compact ? 104 : 120, filter: { type: "multi-select", value: roundOf }, sortValue: file => roundOf(file) ?? "",
          render: file => cell(file, "round", roundValue(file), [{ value: "main", label: roundLabel(file.contest, "") }, ...choices.rounds(file.contest).map(round => ({ value: round, label: roundLabel(file.contest, round) }))], { allowCustom: anyText }) },
        { key: "region", title: copy.region, width: compact ? 100 : 116, filter: { type: "multi-select", value: file => file.region }, sortValue: file => file.region ?? "",
          render: file => cell(file, "region", file.region ?? "", listed(choices.regions(file.contest)), { allowCustom: anyText }) },
        ...(compact ? [] : [{ key: "actions", title: "", role: "actions" as const, width: 212, align: "right" as const, render: (file: SourceSiteFile) =>
          <SourceFileActions locale={locale} file={file} converting={converting} onOpenFile={onOpenFile} onConvertFile={onConvertFile} onRetryFile={onRetryFile} onNavigate={onNavigate} /> }]),
      ]} />
  </div>;
}

/** A file's actions: convert it, open its link, its PDF or its quizzes. */
export function SourceFileActions({ locale, file, converting, onOpenFile, onConvertFile, onRetryFile, onNavigate }: {
  locale: AppSettings["locale"];
  file: SourceSiteFile;
  converting?: ReadonlySet<string>;
  onOpenFile(file: SourceSiteFile): void;
  onConvertFile?(file: SourceSiteFile): void;
  onRetryFile?(file: SourceSiteFile): void;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  return <div className="source-site-file-actions" onClick={event => event.stopPropagation()}>
    {onConvertFile && convertible(file) && !file.pages && <ui.TableActionButton variant="outline" icon={<FileInput />} loading={converting?.has(file.key)}
      disabled={converting?.has(file.key)} aria-label={copy.convertFile}
      title={file.target?.folder ? copy.convertFileHelp.replace("{folder}", file.target.folder) : copy.convertFile} onClick={() => onConvertFile(file)} />}
    {onRetryFile && file.status === "dead-link" && <ui.TableActionButton variant="outline" icon={<Download />} aria-label={copy.retryDeadLink} title={copy.retryDeadLink}
      onClick={() => onRetryFile(file)} />}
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
