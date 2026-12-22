import { useCallback, useEffect, useMemo, useState } from "react";
import { Files, Folder, ScanText, Settings2 } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { coverageCellKey, setSlotNotHeld, type ContestCoverage, type ContestCoverageConfig, type CoverageCell } from "../../domain/contest-coverage";
import { coverageByGrade, type GradeCell } from "../../domain/contest-grade-cells";
import { gridShape, roundTitle, roundTotals, sourceOnlyFiles, gridLevels } from "../../domain/contest-grid";
import { coverageCopy, errorText, fill, shortTitles, slotName } from "../quiz-manager/contest-coverage-copy";
import { V3ContestCoverageSettings } from "../quiz-manager/V3ContestCoverageSettings";
import { V3CoverageCompareDialog } from "../quiz-manager/V3CoverageCompareDialog";
import { V3CoverageMissingDialog } from "../quiz-manager/V3CoverageMissingDialog";
import { ContestCoverageGrid, GridLegend, type GridAction } from "./ContestCoverageGrid";
import { StructureSourcesDialog } from "./StructureSourcesDialog";
import { V3CoverageSourceFiles } from "../quiz-manager/V3CoverageSourceFiles";

export const contestsRoute = "/v2/topics/contests";

/** `started`: it has its folder of quizzes; a contest only the source files name has not. */
type Contest = { folder: string; coverage: ContestCoverage; started: boolean };
type Dialog = { folder: string; action: Exclude<GridAction, { kind: "open" | "expect" }> } | { folder: string; action: { kind: "settings" } };

/** "IKLC PreEcolier" → "PreEcolier": the contest names its section. */
const levelTitles = (folder: string, coverage: ContestCoverage) =>
  new Map([...shortTitles(coverage.levels)].map(([id, title]) => [id, title.replace(new RegExp(`^${folder}\\s+`, "i"), "")]));

/** The contest a /v2/topics/contests?contest=SEAMO route shows. */
/** The contest a route opens: /v2/topics/contests/<contest> (or ?contest= from older links). */
const routeContest = (route: string) => {
  try {
    const url = new URL(route, "app://getgo");
    const segment = url.pathname.slice(contestsRoute.length).split("/").filter(Boolean)[0];
    return segment ? decodeURIComponent(segment) : url.searchParams.get("contest") ?? "";
  } catch { return ""; }
};

/**
 * The contests, listed like a content folder with how complete each one is, round by round; a contest opens its own table: a row
 * per year, a column per level and round. Each mark says whether the paper is converted, missing (and whether the
 * source sites have it) or duplicated; a level only the source sites have shows its papers. Marks open the papers
 * to convert or the quizzes side by side.
 */
export function ContestStructurePage({ locale, route, onNavigate }: { locale: AppSettings["locale"]; route: string; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).contestStructure;
  const coverage = coverageCopy(locale);
  const toast = ui.useToast();
  const [contests, setContests] = useState<Contest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Columns stop at the grade: a grade's regions (Inter, Euro, Canada) share one cell.
  const load = useCallback(() => window.getgo.loadAllContestCoverage()
    .then(items => setContests(items.map(item => ({ ...item, coverage: coverageByGrade(item.coverage) }))
      // Contests under way first, then those not started, each by name.
      .sort((a, b) => Number(b.started) - Number(a.started) || a.folder.localeCompare(b.folder))), cause => setError(errorText(cause))), []);
  useEffect(() => { void load(); }, [load]);
  const titles = useMemo(() => new Map((contests ?? []).map(({ folder, coverage: item }) => [folder, levelTitles(folder, item)])), [contests]);

  const contestOf = (folder: string) => contests?.find(item => item.folder === folder);
  const saveConfig = async (folder: string, config: ContestCoverageConfig) => {
    const next = await window.getgo.saveContestCoverageConfig(folder, config);
    setContests(current => current?.map(item => item.folder === folder ? { ...item, coverage: coverageByGrade(next) } : item) ?? null);
  };
  const setNotHeld = async (folder: string, cell: CoverageCell, notHeld: boolean) => {
    const contest = contestOf(folder);
    // A grade's cell is held or not in every region: marking it adds one entry for all regions, and expecting it
    // again also clears its regions' own entries.
    const parts = notHeld ? [cell] : [cell, ...(cell as Partial<GradeCell>).parts ?? []];
    if (contest) await saveConfig(folder, parts.reduce((config, part) => setSlotNotHeld(config, part, notHeld), contest.coverage.config));
  };
  const readPdfs = async (folder: string) => {
    try {
      // A job reads them; Jobs shows its progress, and the table picks up what it read on the next load.
      await window.getgo.readSourceSitePdfs([], folder);
      toast.show({ title: coverage.readPdfsQueued, job: true });
    } catch (cause) { toast.show({ title: coverage.readPdfsFailed, description: errorText(cause), variant: "error" }); }
  };
  const act = (folder: string) => (action: GridAction) => {
    if (action.kind === "open") onNavigate(action.route);
    else if (action.kind === "expect") void setNotHeld(folder, action.cell, false).catch(cause => setError(errorText(cause)));
    else setDialog({ folder, action });
  };
  const name = (folder: string, cell: CoverageCell) => `${folder} · ${slotName(cell, titles.get(folder) ?? new Map())}`;

  const selected = contests?.find(item => item.folder === routeContest(route));
  const select = (folder: string) => onNavigate(`${contestsRoute}/${encodeURIComponent(folder)}`);
  const roundName = (item: ContestCoverage, round: string) => roundTitle(item, round, locale === "vi" ? "vi" : "en", coverage.mainRound);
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
    return <ui.ControlGroup>
      <ui.SegmentedControl ariaLabel={coverage.showLabel} value={focus ? "problems" : "all"} onValueChange={value => setFocus(value === "problems")}
        options={[{ value: "problems", label: coverage.showProblems }, { value: "all", label: coverage.showAll }]} />
      <ui.ActionMenu label={copy.actions} iconOnly compact items={[
        { id: "sources", label: fill(copy.allSources, { count: files.length }), icon: Files,
          onSelect: () => setDialog({ folder, action: { kind: "sources", title: fill(copy.sourcesTitle, { name: folder }), files } }) },
        { id: "read", label: copy.readPdfs, icon: ScanText, onSelect: () => void readPdfs(folder) },
        { id: "settings", label: copy.settings, icon: Settings2, onSelect: () => setDialog({ folder, action: { kind: "settings" } }) },
      ]} />
    </ui.ControlGroup>;
  };
  // The table first; what its marks mean comes after it.
  const detail = ({ folder, coverage: item, started }: Contest) => {
    const { columns, years } = gridShape(folder, item, started && focus);
    // Not started: no quizzes yet, so its source files, laid out by year and grade where they tell them, then listed.
    if (!started) return <section className="contest-structure-section">
      <p className="contest-coverage-hint">{fill(copy.notStartedHint, { name: folder })}</p>
      {columns.length > 0 && <ContestCoverageGrid folder={folder} coverage={item} columns={columns} years={years} titles={titles.get(folder) ?? new Map()}
        focus={false} copy={coverage} structure={copy} roundName={round => roundName(item, round)} onAction={act(folder)} />}
      <V3CoverageSourceFiles rows={item.sources?.catalog ?? []} copy={coverage} ariaLabel={fill(copy.sourcesTitle, { name: folder })} emptyText={copy.sourcesEmpty}
        status={{ title: coverage.statusFilter, sortValue: file => file.status, render: file =>
          <ui.StatusBadge tone={file.status === "not-paper" || file.status === "unplaced" ? "neutral" : "warning"}>{coverage.catalogStatus[file.status]}</ui.StatusBadge> }} />
    </section>;
    return <section className="contest-structure-section">
      <ContestCoverageGrid folder={folder} coverage={item} columns={columns} years={years} titles={titles.get(folder) ?? new Map()}
        focus={focus} copy={coverage} structure={copy} roundName={round => roundName(item, round)} onAction={act(folder)} />
      <GridLegend copy={coverage} structure={copy} />
      {columns.some(column => !column.level.topicId) && <p className="contest-coverage-hint">{copy.levelsNoTopic}</p>}
    </section>;
  };
  const open = dialog?.action;
  const dialogContest = dialog ? contestOf(dialog.folder) : undefined;

  return <section className="v2-job-page contest-structure-page">
    {selected ? <ui.PageHeader title={selected.folder} actions={actions(selected)} />
      : <><ui.PageHeader title={copy.title} /><p className="contest-coverage-hint">{copy.description}</p></>}
    {error ? <ui.ErrorFrame message={fill(copy.loadFailed, { error })} />
      : !contests ? <ui.PageLoading label={copy.loading} />
      : selected ? detail(selected) : overview}
    {dialog && open?.kind === "missing" && <V3CoverageMissingDialog folderPath={dialog.folder} cell={open.cell} copy={coverage}
      slot={name(dialog.folder, open.cell)}
      candidates={dialogContest?.coverage.sources?.cells[coverageCellKey(open.cell.level, open.cell.year, open.cell.region, open.cell.round)] ?? []}
      onNotHeld={async () => { await setNotHeld(dialog.folder, open.cell, true); setDialog(null); }} onClose={() => setDialog(null)} />}
    {dialog && open?.kind === "compare" && <V3CoverageCompareDialog cell={open.cell} slot={name(dialog.folder, open.cell)} copy={coverage}
      onNavigate={onNavigate} onClose={() => setDialog(null)} />}
    {open?.kind === "sources" && <StructureSourcesDialog title={open.title} files={open.files} copy={copy} coverage={coverage} onClose={() => setDialog(null)} />}
    {dialog && open?.kind === "settings" && dialogContest && <V3ContestCoverageSettings locale={locale} coverage={dialogContest.coverage}
      onClose={() => setDialog(null)} onSave={async config => { await saveConfig(dialog.folder, config); setDialog(null); }} />}
  </section>;
}
