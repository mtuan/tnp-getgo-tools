import { useCallback, useEffect, useMemo, useState } from "react";
import { Files, ScanText, Settings2 } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { coverageCellKey, setSlotNotHeld, type ContestCoverage, type ContestCoverageConfig, type CoverageCell } from "../../domain/contest-coverage";
import { gridShape, roundTitle, roundTotals, sourceOnlyFiles, gridLevels } from "../../domain/contest-grid";
import { coverageCopy, errorText, fill, shortTitles, slotName } from "../quiz-manager/contest-coverage-copy";
import { V3ContestCoverageSettings } from "../quiz-manager/V3ContestCoverageSettings";
import { V3CoverageCompareDialog } from "../quiz-manager/V3CoverageCompareDialog";
import { V3CoverageMissingDialog } from "../quiz-manager/V3CoverageMissingDialog";
import { ContestCoverageGrid, GridLegend, type GridAction } from "./ContestCoverageGrid";
import { StructureSourcesDialog } from "./StructureSourcesDialog";

export const contestsRoute = "/v2/topics/contests";

type Contest = { folder: string; coverage: ContestCoverage };
type Dialog = { folder: string; action: Exclude<GridAction, { kind: "open" | "expect" }> } | { folder: string; action: { kind: "settings" } };

/** "IKLC PreEcolier" → "PreEcolier": the contest names its section. */
const levelTitles = (folder: string, coverage: ContestCoverage) =>
  new Map([...shortTitles(coverage.levels)].map(([id, title]) => [id, title.replace(new RegExp(`^${folder}\\s+`, "i"), "")]));

/** The contest a /v2/topics/contests?contest=SEAMO route shows. */
const routeContest = (route: string) => { try { return new URL(route, "app://getgo").searchParams.get("contest") ?? ""; } catch { return ""; } };

/**
 * The contests: an overview of how complete each one is, round by round, and the chosen contest's table: a row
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
  const load = useCallback(() => window.getgo.loadAllContestCoverage().then(setContests, cause => setError(errorText(cause))), []);
  useEffect(() => { void load(); }, [load]);
  const titles = useMemo(() => new Map((contests ?? []).map(({ folder, coverage: item }) => [folder, levelTitles(folder, item)])), [contests]);

  const contestOf = (folder: string) => contests?.find(item => item.folder === folder);
  const saveConfig = async (folder: string, config: ContestCoverageConfig) => {
    const next = await window.getgo.saveContestCoverageConfig(folder, config);
    setContests(current => current?.map(item => item.folder === folder ? { folder, coverage: next } : item) ?? null);
  };
  const setNotHeld = async (folder: string, cell: CoverageCell, notHeld: boolean) => {
    const contest = contestOf(folder);
    if (contest) await saveConfig(folder, setSlotNotHeld(contest.coverage.config, cell, notHeld));
  };
  const readPdfs = async (folder: string) => {
    try {
      const result = await window.getgo.readContestSourcePdfs(folder);
      toast.show({ title: result.total ? fill(coverage.readPdfsDone, { read: result.read }) : coverage.readPdfsNone });
      if (result.read) await load();
    } catch (cause) { toast.show({ title: coverage.readPdfsFailed, description: errorText(cause), variant: "error" }); }
  };
  const act = (folder: string) => (action: GridAction) => {
    if (action.kind === "open") onNavigate(action.route);
    else if (action.kind === "expect") void setNotHeld(folder, action.cell, false).catch(cause => setError(errorText(cause)));
    else setDialog({ folder, action });
  };
  const name = (folder: string, cell: CoverageCell) => `${folder} · ${slotName(cell, titles.get(folder) ?? new Map())}`;

  const selected = contests?.find(item => item.folder === routeContest(route)) ?? contests?.[0];
  const select = (folder: string) => onNavigate(`${contestsRoute}?contest=${encodeURIComponent(folder)}`);
  const roundName = (item: ContestCoverage, round: string) => roundTitle(item, round, locale === "vi" ? "vi" : "en", coverage.mainRound);
  const overview = contests && <ui.DataTable<Contest> rows={contests} rowKey={item => item.folder} ariaLabel={copy.overviewLabel}
    selectedRowKey={selected?.folder} onRowClick={item => select(item.folder)} emptyText={copy.empty} emptyScope="section" columns={[
      { key: "contest", title: copy.contest, width: 120, render: item => <strong>{item.folder}</strong> },
      { key: "rounds", title: copy.rounds, render: item => <span className="contest-structure-summary">
        {roundTotals(item.coverage).map(total => <ui.StatusBadge key={total.round} tone={total.have === total.expected ? "success" : "danger"}>
          {fill(copy.roundProgress, { round: roundName(item.coverage, total.round), have: total.have, expected: total.expected })}</ui.StatusBadge>)}
      </span> },
      { key: "missing", title: coverage.status.missing, width: 100, align: "center", render: item => item.coverage.totals.missing || "—" },
      { key: "duplicate", title: coverage.status.duplicate, width: 100, align: "center", render: item => item.coverage.totals.duplicate || "—" },
      { key: "noTopic", title: copy.noTopic, width: 120, align: "center", render: item =>
        gridLevels(item.folder, item.coverage).filter(level => !level.topicId).reduce((count, level) => count + sourceOnlyFiles(item.coverage, level.slug).length, 0) || "—" },
      { key: "complete", title: copy.complete, width: 130, render: item => {
        const { missing, duplicate } = item.coverage.totals;
        return missing ? <ui.StatusBadge tone="danger">{fill(copy.summaryMissing, { count: missing })}</ui.StatusBadge>
          : <ui.StatusBadge tone={duplicate ? "warning" : "success"}>{copy.completeYes}</ui.StatusBadge>;
      } },
    ]} />;
  const detail = (contest: Contest) => {
    const { folder, coverage: item } = contest;
    const { columns, years } = gridShape(folder, item, focus);
    const files = item.sources?.catalog ?? [];
    return <section className="contest-structure-section">
      <div className="contest-structure-heading">
        <h3>{folder}</h3>
        <span className="contest-structure-summary">
          {roundTotals(item).map(total => <ui.StatusBadge key={total.round} tone={total.have === total.expected ? "success" : "danger"}>
            {fill(copy.roundProgress, { round: roundName(item, total.round), have: total.have, expected: total.expected })}</ui.StatusBadge>)}
        </span>
        <ui.SegmentedControl ariaLabel={coverage.showLabel} value={focus ? "problems" : "all"} onValueChange={value => setFocus(value === "problems")}
          options={[{ value: "problems", label: coverage.showProblems }, { value: "all", label: coverage.showAll }]} />
        <ui.ActionMenu label={copy.actions} iconOnly compact items={[
          { id: "sources", label: fill(copy.allSources, { count: files.length }), icon: Files,
            onSelect: () => setDialog({ folder, action: { kind: "sources", title: fill(copy.sourcesTitle, { name: folder }), files } }) },
          { id: "read", label: copy.readPdfs, icon: ScanText, onSelect: () => void readPdfs(folder) },
          { id: "settings", label: copy.settings, icon: Settings2, onSelect: () => setDialog({ folder, action: { kind: "settings" } }) },
        ]} />
      </div>
      <GridLegend copy={coverage} structure={copy} />
      <ContestCoverageGrid folder={folder} coverage={item} columns={columns} years={years} titles={titles.get(folder) ?? new Map()}
        focus={focus} copy={coverage} structure={copy} roundName={round => roundName(item, round)} onAction={act(folder)} />
      {columns.some(column => !column.level.topicId) && <p className="contest-coverage-hint">{copy.levelsNoTopic}</p>}
    </section>;
  };
  const open = dialog?.action;
  const dialogContest = dialog ? contestOf(dialog.folder) : undefined;

  return <section className="v2-job-page contest-structure-page">
    <ui.PageHeader title={copy.title} />
    <p className="contest-coverage-hint">{copy.description}</p>
    {error ? <ui.ErrorFrame message={fill(copy.loadFailed, { error })} />
      : !contests ? <ui.PageLoading label={copy.loading} />
      : <>{overview}{selected && detail(selected)}</>}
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
