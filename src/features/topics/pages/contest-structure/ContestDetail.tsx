import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { FileInput } from "lucide-react";
import { useFillHeight } from "./useFillHeight";
import * as ui from "../../../../shared/ui";
import type { ContestCoverage, CoverageCell } from "../../domain/contest-coverage";
import { hasMainRound } from "../../domain/contest-rounds";
import { contestMatrix, scopeMatrix, type MatrixCell, type MatrixColumn } from "../../domain/contest-matrix";
import { errorText, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import { V3CoverageSourceFiles } from "../quiz-manager/V3CoverageSourceFiles";
import { ContestCellPanel } from "./ContestCellPanel";
import { ContestCompareView, type SetRegion } from "./ContestCompareView";
import { contestCellFromRoute, contestRoute, contestsRoute, withContestCell } from "../../domain/contest-routes";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import type en from "../../../../shared/localization/en.json";
import { ContestMatrixGrid, gradeTitle } from "./ContestMatrixGrid";
import type { StructureCopy } from "./StructureSourcesDialog";

const panelWidthKey = "contest-cell-panel-width";

/**
 * One contest: how much of it is converted, its table of years by round and grade, then the papers whose year or
 * grade could not be read.
 */
export function ContestDetail({ folder, route, coverage, started, titles, copy, coverageCopy, sourceCopy, roundName, onNavigate, onSetHeld, onMark, onDistinct, onConverting, onRegion, scope }: {
  folder: string; route: string; coverage: ContestCoverage; started: boolean; titles: Map<string, string>;
  copy: StructureCopy; coverageCopy: CoverageCopy; sourceCopy: typeof en.sourceSites; roundName(round: string): string; onNavigate(route: string): void;
  onSetHeld(slots: CoverageCell[], held: boolean): Promise<void>;
  onMark(item: string, keep: string | null): Promise<void>;
  onDistinct(a: string, b: string, distinct: boolean): Promise<void>;
  onConverting(jobIds: string[]): void;
  /** Sets a quiz's or copy's country or region (Compare). */
  onRegion?: SetRegion;
  /** Only these columns (one folder or level of the contest, on its own page); the route there keeps its own path. */
  scope?: (column: MatrixColumn) => boolean;
}) {
  const text = copy.matrix;
  const matrix = useMemo(() => { const whole = contestMatrix(folder, coverage); return scope ? scopeMatrix(whole, scope) : whole; }, [folder, coverage, scope]);
  // Papers that name no round sit in the main round; where the contest's rounds are all named (TIMO's Pre-NE, Heat,
  // Final) and no folder says it has a main round, that column is the papers whose round is not known.
  const unknownRound = !hasMainRound(folder) || !coverage.roundTitles?.[""] && !coverage.cells.some(cell => cell.round === "") && matrix.columns.some(item => item.round !== "");
  const roundTitle = (round: string) => round === "" && unknownRound ? text.unknownRound : roundName(round);
  // The open cell and the item chosen in it are in the route (?year=&round=&grade=&item=), so it can be pasted and reopened.
  const selection = contestCellFromRoute(route);
  const openKey = selection?.key ?? null;
  // On a folder's page the cell goes in that page's route; on the Contests page, in the contest's.
  // (A contest folder's own Coverage tab has no scope but is still a folder page: it stays there.)
  const cellRoute = (cell: Parameters<typeof contestRoute>[1]) => route.startsWith(contestsRoute) ? contestRoute(folder, cell) : withContestCell(route, cell);
  const openCell = (cell: MatrixCell | null, item?: string, compare?: string[]) =>
    onNavigate(cellRoute(cell && { year: cell.year, round: cell.round, grade: cell.grade, item, compare }));
  // The cell beside the table, found again in each new table (after marking it held, say).
  const open: MatrixCell | null = openKey ? matrix.cells[openKey] ?? null : null;
  const [panelWidth, setPanelWidth] = useState(() => readPreference(panelWidthKey, 520));
  const layout = useRef<HTMLDivElement>(null);
  // The table and the panel fill the rest of the page, each scrolling on its own: the page itself does not.
  const height = useFillHeight(layout);
  // The selected badge (else cell) in view, centred in the table's own scroll areas, when the route names one and
  // it is not fully visible yet (a link, a reload, back from Compare): not on every click of a badge in view.
  const tableRef = useRef<HTMLDivElement>(null);
  const shownKey = useRef<string | null>(null);
  const selectedKey = selection ? `${selection.key}|${selection.item ?? ""}` : null;
  const comparing = Boolean(selection?.compare);
  useEffect(() => {
    // Compare replaces the table: on the way back, the table shows the cell again.
    if (comparing) { shownKey.current = null; return; }
    const table = tableRef.current;
    if (!table || !selectedKey || shownKey.current === selectedKey) return;
    const target = table.querySelector<HTMLElement>(".contest-coverage-slot.is-selected, .contest-coverage-badges.is-selected");
    if (!target) return;
    shownKey.current = selectedKey;
    const box = target.getBoundingClientRect();
    const view = table.getBoundingClientRect();
    const head = table.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const firstColumn = 80;
    const visible = box.top >= view.top + head && box.bottom <= view.bottom && box.left >= view.left + firstColumn && box.right <= view.right;
    if (!visible) target.scrollIntoView({ block: "center", inline: "center" });
  }, [selectedKey, matrix, comparing]);
  const [quizView, setQuizView] = useState<"quiz" | "pdf">("quiz");
  const years = matrix.years;
  // Every country or region the contest names: its settings', its papers' and its quizzes'.
  const regions = useMemo(() => [...new Set([...coverage.config.regions ?? [], ...(coverage.sources?.catalog ?? []).map(file => file.facts.region ?? ""),
    ...coverage.cells.flatMap(cell => [...cell.quizzes, ...cell.extras].map(quiz => quiz.storedRegion ?? ""))].filter(Boolean))].sort(), [coverage]);
  const column = open && matrix.columns.find(item => item.round === open.round && item.grade === open.grade);
  const slot = open && column ? [folder, roundTitle(open.round), (column.topicId && titles.get(column.topicId)) || gradeTitle(open.grade), open.year].join(" · ") : "";
  // Papers with no year or grade belong to no level: listed on the contest's own table only.
  const unplaced = scope ? [] : matrix.unplaced.files;
  const unplacedQuizzes = scope ? [] : matrix.unplaced.quizzes;
  return <section className="contest-structure-section">
    {!selection?.compare && <ImportAllButton folder={folder} matrix={matrix} coverage={coverageCopy} onConverting={onConverting} />}
    {!started && <p className="contest-coverage-hint">{fill(copy.notStartedHint, { name: folder })}</p>}
    {/* The open cell's quizzes and copies side by side, in place of the table (?compare= in the route). */}
    {open && selection?.compare ? <ContestCompareView key={open.key} cell={open} slot={slot} topicId={column?.topicId} folder={folder} copy={copy}
      coverage={coverageCopy} sourceCopy={sourceCopy} selected={selection.compare.length ? selection.compare : undefined}
      onSelect={keys => openCell(open, selection.item, keys.length ? keys : [""])} onNavigate={onNavigate}
      onMark={onMark} onDistinct={onDistinct} onConverting={onConverting} onClose={() => openCell(open, selection.item)}
      regions={regions} onRegion={onRegion} />
    : <div ref={layout} className={`source-site-files-layout${open ? " has-panel" : ""}`}
      style={{ ...open ? { "--source-file-panel-width": `${panelWidth}px` } : {}, ...height ? { height } : {} } as CSSProperties}>
      <div ref={tableRef} className="contest-cell-table">{matrix.columns.length > 0
        ? <ContestMatrixGrid folder={folder} matrix={matrix} years={years} titles={titles} copy={copy} roundName={roundTitle} selectedKey={openKey}
          selectedItem={selection?.item} onOpen={(cell, item) => openCell(cell, item)} />
        : <ui.EmptyState scope="section" title={text.noTable} />}
        {/* Below the table, in its column: scrolled with it, the page itself does not scroll. */}
        {(unplaced.length > 0 || unplacedQuizzes.length > 0) && <section className="contest-structure-unplaced">
          <h2>{text.unplacedTitle}</h2>
          <p className="contest-coverage-hint">{text.unplacedHint}</p>
          {unplaced.length > 0 && <V3CoverageSourceFiles rows={unplaced} copy={coverageCopy} ariaLabel={text.unplacedTitle} emptyText={copy.sourcesEmpty} onNavigate={onNavigate}
            status={{ title: coverageCopy.statusFilter, sortValue: file => file.status, render: file =>
              <ui.StatusBadge tone="neutral">{coverageCopy.catalogStatus[file.status]}</ui.StatusBadge> }} />}
          {unplacedQuizzes.length > 0 && <div className="v3-folder-entry-copy">
            {unplacedQuizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" disabled={!quiz.route}
              onClick={() => quiz.route && onNavigate(quiz.route)}>{quiz.title}</ui.Button>)}
          </div>}
        </section>}
      </div>
      {open && <ui.ResizeHandle ariaLabel={text.resize} value={panelWidth} min={360}
        max={(layout.current?.clientWidth ?? 1200) - 360} onChange={setPanelWidth} onCommit={width => writePreference(panelWidthKey, width)} />}
      {open && <ContestCellPanel key={open.key} cell={open} slot={slot} topicId={column?.topicId} folder={folder} copy={copy} coverage={coverageCopy}
        sourceCopy={sourceCopy} onCompare={() => openCell(open, selection?.item, [])} onNavigate={onNavigate} chosen={selection?.item} view={quizView} onView={setQuizView} onClose={() => openCell(null)}
        onHeld={started && open.slots.length ? held => onSetHeld(open.slots, held) : undefined}
        onMark={onMark} onDistinct={onDistinct} onConverting={onConverting} />}
    </div>}
  </section>;
}

/**
 * One button in the page header: every paper of the table not converted yet goes into its own cell (its level, year
 * and round) and one import job converts them all, as each cell's own convert button does for one.
 */
function ImportAllButton({ folder, matrix, coverage, onConverting }: {
  folder: string; matrix: ReturnType<typeof contestMatrix>; coverage: CoverageCopy; onConverting(jobIds: string[]): void;
}) {
  const toast = ui.useToast();
  // The page header's actions (the shell draws the header after this mounts, so it is looked for until it is there).
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let found: HTMLElement | null = null;
    const look = () => {
      if (found?.isConnected) return;
      found = document.querySelector<HTMLElement>(".ui-page-header-actions");
      setHost(found);
    };
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  const papers = useMemo(() => Object.values(matrix.cells).flatMap(cell => {
    const column = matrix.columns.find(item => item.round === cell.round && item.grade === cell.grade);
    return cell.papers.filter(paper => !paper.quizzes.length && paper.copies[0]?.path)
      .map(paper => ({ file: paper.copies[0], slot: { level: column?.topicId ?? cell.grade, year: cell.year, round: cell.round } }));
  }), [matrix]);
  const run = async () => {
    const placed: string[] = [];
    const failed: string[] = [];
    for (const { file, slot } of papers) {
      try { placed.push(await window.getgo.placeContestSourceFile(folder, file.path!, slot, file.pages)); }
      catch (cause) { failed.push(`${(file.path ?? file.url).split("/").pop()}: ${errorText(cause)}`); }
    }
    if (placed.length) {
      const before = new Set((await window.getgo.getBackgroundJobs()).jobs.map(job => job.id));
      const after = await window.getgo.startArchiveV3Import({ includeFiles: [...new Set(placed)], aiProvider: "auto", dynamic: false });
      onConverting(after.jobs.map(job => job.id).filter(id => !before.has(id)));
      toast.show({ title: coverage.convertStarted, description: fill(coverage.importAllStarted, { count: placed.length }), job: true });
    }
    if (failed.length) toast.show({ title: fill(coverage.importAllFailed, { count: failed.length }), description: failed.join("\n"), variant: "error" });
  };
  const button = <ui.ConfirmPopover label={coverage.importAll} description={fill(coverage.importAllConfirm, { count: papers.length })}
    triggerLabel={papers.length ? fill(coverage.importAllCount, { count: papers.length }) : coverage.importAllNone}
    confirmLabel={coverage.importAll} cancelLabel={coverage.cancel} disabled={!papers.length}
    icon={<FileInput />} color="primary" triggerVariant="outline" onConfirm={run} />;
  return host ? createPortal(button, host) : null;
}
