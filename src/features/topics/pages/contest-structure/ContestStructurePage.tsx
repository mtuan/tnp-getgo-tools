import { useCallback, useEffect, useMemo, useState } from "react";
import { Files, Folder, ScanText, Settings2 } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { setSlotNotHeld, type ContestMarks, type ContestCoverage, type ContestCoverageConfig, type CoverageCell } from "../../domain/contest-coverage";
import { coverageByGrade, type GradeCell } from "../../domain/contest-grade-cells";
import { roundTitle, roundTotals, sourceOnlyFiles, gridLevels } from "../../domain/contest-grid";
import { coverageCopy, errorText, fill, shortTitles } from "../quiz-manager/contest-coverage-copy";
import { V3ContestCoverageSettings } from "../quiz-manager/V3ContestCoverageSettings";
import type { CatalogFile } from "../../domain/contest-source-candidates";
import { StructureSourcesDialog } from "./StructureSourcesDialog";
import { ContestDetail } from "./ContestDetail";
import { useJobsWatch } from "./useJobsWatch";

import { contestRoute, contestsRoute } from "../../domain/contest-routes";

export { contestsRoute };

/** `started`: it has its folder of quizzes; a contest only the source files name has not. */
type Contest = { folder: string; coverage: ContestCoverage; started: boolean };
type Dialog = { folder: string; action: { kind: "sources"; title: string; files: CatalogFile[] } } | { folder: string; action: { kind: "settings" } };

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
  // Papers converted from a cell: once their import jobs end, the table is read again to show the new quizzes.
  const converted = useCallback(() => { void load(); toast.show({ title: copy.matrix.convertDone }); }, [load, toast, copy]);
  const watchJobs = useJobsWatch(converted);
  const titles = useMemo(() => new Map((contests ?? []).map(({ folder, coverage: item }) => [folder, levelTitles(folder, item)])), [contests]);

  const contestOf = (folder: string) => contests?.find(item => item.folder === folder);
  const saveConfig = async (folder: string, config: ContestCoverageConfig) => {
    const next = await window.getgo.saveContestCoverageConfig(folder, config);
    setContests(current => current?.map(item => item.folder === folder ? { ...item, coverage: { ...coverageByGrade(next), duplicates: item.coverage.duplicates, distinct: item.coverage.distinct } } : item) ?? null);
  };
  const readPdfs = async (folder: string) => {
    try {
      // A job reads them; Jobs shows its progress, and the table picks up what it read on the next load.
      await window.getgo.readSourceSitePdfs([], folder);
      toast.show({ title: coverage.readPdfsQueued, job: true });
    } catch (cause) { toast.show({ title: coverage.readPdfsFailed, description: errorText(cause), variant: "error" }); }
  };

  const selected = contests?.find(item => item.folder === routeContest(route));
  const select = (folder: string) => onNavigate(contestRoute(folder));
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
  // Marks a cell's slots as held or not, in one save. A grade's cell is held or not in every region: marking it adds
  // one entry for all regions, and expecting it again also clears its regions' own entries.
  const setHeld = async (folder: string, slots: CoverageCell[], held: boolean) => {
    const contest = contestOf(folder);
    const parts = slots.flatMap(slot => held ? [slot, ...(slot as Partial<GradeCell>).parts ?? []] : [slot]);
    if (contest) await saveConfig(folder, parts.reduce((config, part) => setSlotNotHeld(config, part, !held), contest.coverage.config));
  };
  const setMarks = (folder: string, marks: ContestMarks) =>
    setContests(current => current?.map(item => item.folder === folder ? { ...item, coverage: { ...item.coverage, ...marks } } : item) ?? null);
  const detail = ({ folder, coverage: item, started }: Contest) => <ContestDetail key={folder} folder={folder} route={route} coverage={item} started={started}
    focus={focus} titles={titles.get(folder) ?? new Map()} copy={copy} coverageCopy={coverage} sourceCopy={(locale === "vi" ? vi : en).sourceSites} roundName={round => roundName(item, round)}
    onNavigate={onNavigate} onSetHeld={(slots, held) => setHeld(folder, slots, held)} onConverting={watchJobs}
    onMark={async (entry, keep) => {
      // Kept with the sources, so a contest with no folder can have marks and stays not started.
      setMarks(folder, await window.getgo.saveContestDuplicate(folder, entry, keep));
    }}
    onDistinct={async (a, b, distinct) => setMarks(folder, await window.getgo.saveContestDistinct(folder, a, b, distinct))} />;
  const open = dialog?.action;
  const dialogContest = dialog ? contestOf(dialog.folder) : undefined;

  return <section className="v2-job-page contest-structure-page">
    {selected ? <ui.PageHeader title={selected.folder} actions={actions(selected)} />
      : <><ui.PageHeader title={copy.title} /><p className="contest-coverage-hint">{copy.description}</p></>}
    {error ? <ui.ErrorFrame message={fill(copy.loadFailed, { error })} />
      : !contests ? <ui.PageLoading label={copy.loading} />
      : selected ? detail(selected) : overview}
    {open?.kind === "sources" && <StructureSourcesDialog title={open.title} files={open.files} copy={copy} coverage={coverage} onNavigate={onNavigate} onClose={() => setDialog(null)} />}
    {dialog && open?.kind === "settings" && dialogContest && <V3ContestCoverageSettings locale={locale} coverage={dialogContest.coverage}
      onClose={() => setDialog(null)} onSave={async config => { await saveConfig(dialog.folder, config); setDialog(null); }} />}
  </section>;
}
