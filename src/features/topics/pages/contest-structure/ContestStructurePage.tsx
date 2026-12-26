import { useMemo, useState } from "react";
import { Files, Folder, RefreshCw, ScanText, Settings2, Store } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import type { ContestCoverage } from "../../domain/contest-coverage";
import { roundTotals, sourceOnlyFiles, gridLevels } from "../../domain/contest-grid";
import { coverageCopy, errorText, fill } from "../quiz-manager/contest-coverage-copy";
import { V3ContestCoverageSettings } from "../quiz-manager/V3ContestCoverageSettings";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import { ContestSchedule, type ScheduleView } from "./ContestSchedule";
import { StructureSourcesDialog } from "./StructureSourcesDialog";
import { useContestSchedule } from "./useContestSchedule";
import { useContestCoverage, type Contest } from "./useContestCoverage";

import { contestRoute, contestsRoute, contestsTab } from "../../domain/contest-routes";
import { marketRoute } from "../../../market-preview/domain/market-routes";

export { contestsRoute };

type Dialog = { folder: string; action: { kind: "sources"; title: string; files: CatalogFile[] } } | { folder: string; action: { kind: "settings" } };


/** The contest a /v2/topics/contests?contest=SEAMO route shows. */
/** The contest a route opens: /v2/topics/contests/<contest> (or ?contest= from older links). */
const routeContest = (route: string) => {
  try {
    const url = new URL(route, "app://getgo");
    const segment = url.pathname.slice(contestsRoute.length).split("/").filter(Boolean)[0];
    return segment ? decodeURIComponent(segment) : url.searchParams.get("contest") ?? "";
  } catch { return ""; }
};

type PageProps = { locale: AppSettings["locale"]; route: string; onNavigate(route: string): void };

/**
 * The contests, listed like a content folder with how complete each one is, round by round; a contest opens its own table: a row
 * per year, a column per level and round. Each mark says whether the paper is converted, missing (and whether the
 * source sites have it) or duplicated; a level only the source sites have shows its papers. Marks open the papers
 * to convert or the quizzes side by side.
 */
export function ContestStructurePage({ locale, route, onNavigate }: PageProps) {
  const copy = (locale === "vi" ? vi : en).contestStructure;
  const coverage = coverageCopy(locale);
  const toast = ui.useToast();
  const { contests, error, contestOf, saveConfig, roundName, detail: contestDetail } = useContestCoverage(locale, onNavigate);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const readPdfs = async (folder: string) => {
    try {
      // A job reads them; Jobs shows its progress, and the table picks up what it read on the next load.
      await window.getgo.readSourceSitePdfs([], folder);
      toast.show({ title: coverage.readPdfsQueued, job: true });
    } catch (cause) { toast.show({ title: coverage.readPdfsFailed, description: errorText(cause), variant: "error" }); }
  };

  const routed = routeContest(route);
  const selected = contests?.find(item => item.folder === routed);
  // While the contests load, a contest's route already shows its own name and tabs, not the list's.
  const opened = selected?.folder ?? (contests ? "" : routed);
  const select = (folder: string) => onNavigate(contestRoute(folder));
  const tab = contestsTab(route);
  const [scheduleView, setScheduleView] = useState<ScheduleView>("upcoming");
  const { schedule, checking, check } = useContestSchedule(locale, tab === "schedule");
  const folders = useMemo(() => (contests ?? []).map(item => item.folder), [contests]);
  const rounds = (item: ContestCoverage) => <span className="contest-structure-summary">
    {roundTotals(item).map(total => <ui.StatusBadge key={total.round} tone={total.have === total.expected ? "success" : "danger"}>
      {fill(copy.roundProgress, { round: roundName(item, total.round), have: total.have, expected: total.expected })}</ui.StatusBadge>)}
  </span>;
  // The contests, laid out like a content folder's list; a contest opens its checklist table on its own.
  const overview = contests && <ui.DataTable<Contest> rows={contests} rowKey={item => item.folder} ariaLabel={copy.overviewLabel}
    onRowClick={item => select(item.folder)} emptyText={copy.empty} emptyScope="section" columns={[
      { key: "contest", title: copy.contest, render: item => <div className="v3-folder-entry">
        <span className="manager-list-icon manager-list-icon-default" aria-hidden="true"><Folder /></span>
        <div className="v3-folder-entry-copy"><strong>{item.folder}</strong>
          <span>{item.started ? roundTotals(item.coverage).map(total => roundName(item.coverage, total.round)).join(" · ")
            : fill(copy.sourceFilesCount, { count: item.coverage.sources?.catalog.length ?? 0 })}</span></div>
      </div> },
      { key: "rounds", title: copy.rounds, width: 280, render: item => item.started ? rounds(item.coverage) : "—" },
      { key: "levels", title: copy.levels, width: 90, align: "center", render: item => gridLevels(item.folder, item.coverage).filter(level => level.topicId).length },
      { key: "quizzes", title: copy.quizzes, width: 90, align: "center", render: item =>
        item.coverage.cells.reduce((count, cell) => count + cell.quizzes.length + cell.extras.length, 0) + item.coverage.unplaced.length },
      { key: "noTopic", title: copy.noTopic, width: 120, align: "center", render: item =>
        gridLevels(item.folder, item.coverage).filter(level => !level.topicId).reduce((count, level) => count + sourceOnlyFiles(item.coverage, level.slug).length, 0) || "—" },
      { key: "complete", title: copy.complete, width: 150, align: "right", render: item => {
        if (!item.started) return <span className="contest-structure-summary is-end"><ui.StatusBadge tone="neutral">{copy.notStarted}</ui.StatusBadge></span>;
        const { missing, duplicate } = item.coverage.totals;
        return <span className="contest-structure-summary is-end">
          {missing > 0 && <ui.StatusBadge tone="danger">{fill(copy.summaryMissing, { count: missing })}</ui.StatusBadge>}
          {duplicate > 0 && <ui.StatusBadge tone="warning">{fill(copy.summaryDuplicate, { count: duplicate })}</ui.StatusBadge>}
          {!missing && !duplicate && <ui.StatusBadge tone="success">{copy.completeYes}</ui.StatusBadge>}
        </span>;
      } },
    ]} />;
  // The table's controls sit in the page header, beside the breadcrumbs.
  const actions = ({ folder, coverage: item, started }: Contest) => {
    const files = item.sources?.catalog ?? [];
    // Coverage settings are kept in the contest's folder, which a contest not started has not.
    if (!started) return <ui.ActionMenu label={copy.actions} iconOnly compact items={[
      { id: "read", label: copy.readPdfs, icon: ScanText, onSelect: () => void readPdfs(folder) },
    ]} />;
    return <ui.ActionMenu label={copy.actions} iconOnly compact items={[
      { id: "sources", label: fill(copy.allSources, { count: files.length }), icon: Files,
        onSelect: () => setDialog({ folder, action: { kind: "sources", title: fill(copy.sourcesTitle, { name: folder }), files } }) },
      { id: "read", label: copy.readPdfs, icon: ScanText, onSelect: () => void readPdfs(folder) },
      { id: "settings", label: copy.settings, icon: Settings2, onSelect: () => setDialog({ folder, action: { kind: "settings" } }) },
    ]} />;
  };
  const detail = (contest: Contest) => contestDetail(contest, { route });
  const open = dialog?.action;
  const dialogContest = dialog ? contestOf(dialog.folder) : undefined;

  return <section className="v2-job-page contest-structure-page">
    {opened ? <ui.PageHeader title={opened} actions={<ui.ControlGroup>
        <ui.Button icon={<Store size={16} />} onClick={() => onNavigate(marketRoute(opened))}>{(locale === "vi" ? vi : en).marketPreview.localTab}</ui.Button>
        {selected && actions(selected)}
      </ui.ControlGroup>} />
      : <><ui.PageHeader title={copy.title} actions={tab === "schedule" ? <ui.ControlGroup>
          <ui.SegmentedControl className="contest-schedule-view" ariaLabel={copy.schedule.showLabel} value={scheduleView} onValueChange={value => setScheduleView(value as ScheduleView)}
            options={[{ value: "upcoming", label: copy.schedule.upcoming }, { value: "season", label: copy.schedule.season }]} />
          <ui.Button icon={<RefreshCw size={16} />} loading={checking} onClick={() => void check()}>
            {checking ? copy.schedule.checking : copy.schedule.checkNow}</ui.Button>
        </ui.ControlGroup> : undefined} />
        <ui.Tabs variant="underline" ariaLabel={copy.schedule.tabsLabel} value={tab}
          items={[{ id: "contests", label: copy.schedule.tabContests }, { id: "schedule", label: copy.schedule.tabSchedule }]}
          onChange={next => onNavigate(next === "schedule" ? `${contestsRoute}?tab=schedule` : contestsRoute)} />
        {tab === "contests" && <p className="contest-coverage-hint">{copy.description}</p>}</>}
    {tab === "schedule" ? <ContestSchedule locale={locale} schedule={schedule} view={scheduleView} contests={folders} onOpenContest={select} />
      : error ? <ui.ErrorFrame message={fill(copy.loadFailed, { error })} />
      : !contests ? <ui.PageLoading label={copy.loading} />
      : selected ? detail(selected) : overview}
    {open?.kind === "sources" && <StructureSourcesDialog title={open.title} files={open.files} copy={copy} coverage={coverage} onNavigate={onNavigate} onClose={() => setDialog(null)} />}
    {dialog && open?.kind === "settings" && dialogContest && <V3ContestCoverageSettings locale={locale} coverage={dialogContest.coverage}
      onClose={() => setDialog(null)} onSave={async config => { await saveConfig(dialog.folder, config); setDialog(null); }} />}
  </section>;
}
