import { useMemo, useRef, useState, type CSSProperties } from "react";
import * as ui from "../../../../shared/ui";
import type { ContestCoverage, CoverageCell } from "../../domain/contest-coverage";
import { contestMatrix, matrixTotals, scopeMatrix, type MatrixCell, type MatrixColumn } from "../../domain/contest-matrix";
import { fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import { V3CoverageSourceFiles } from "../quiz-manager/V3CoverageSourceFiles";
import { ContestCellPanel } from "./ContestCellPanel";
import { contestCellFromRoute, contestRoute, withContestCell } from "../../domain/contest-routes";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import type en from "../../../../shared/localization/en.json";
import { ContestMatrixGrid, MatrixLegend, gradeTitle, matrixTones } from "./ContestMatrixGrid";
import type { StructureCopy } from "./StructureSourcesDialog";

const panelWidthKey = "contest-cell-panel-width";

/**
 * One contest: how much of it is converted, its table of years by round and grade, then the papers whose year or
 * grade could not be read. `focus`: only the years with a paper to convert, missing or held twice.
 */
export function ContestDetail({ folder, route, coverage, started, focus, titles, copy, coverageCopy, sourceCopy, roundName, onNavigate, onSetHeld, onMark, onDistinct, onConverting, scope }: {
  folder: string; route: string; coverage: ContestCoverage; started: boolean; focus: boolean; titles: Map<string, string>;
  copy: StructureCopy; coverageCopy: CoverageCopy; sourceCopy: typeof en.sourceSites; roundName(round: string): string; onNavigate(route: string): void;
  onSetHeld(slots: CoverageCell[], held: boolean): Promise<void>;
  onMark(item: string, keep: string | null): Promise<void>;
  onDistinct(a: string, b: string, distinct: boolean): Promise<void>;
  onConverting(jobIds: string[]): void;
  /** Only these columns (one folder or level of the contest, on its own page); the route there keeps its own path. */
  scope?: (column: MatrixColumn) => boolean;
}) {
  const text = copy.matrix;
  const matrix = useMemo(() => { const whole = contestMatrix(folder, coverage); return scope ? scopeMatrix(whole, scope) : whole; }, [folder, coverage, scope]);
  // Papers that name no round sit in the main round; where the contest's rounds are all named (TIMO's Pre-NE, Heat,
  // Final) and no folder says it has a main round, that column is the papers whose round is not known.
  const unknownRound = !coverage.cells.some(cell => cell.round === "") && matrix.columns.some(item => item.round !== "");
  const roundTitle = (round: string) => round === "" && unknownRound ? text.unknownRound : roundName(round);
  const totals = matrixTotals(matrix);
  // The open cell and the item chosen in it are in the route (?year=&round=&grade=&item=), so it can be pasted and reopened.
  const selection = contestCellFromRoute(route);
  const openKey = selection?.key ?? null;
  // On a folder's page the cell goes in that page's route; on the Contests page, in the contest's.
  const cellRoute = (cell: Parameters<typeof contestRoute>[1]) => scope ? withContestCell(route, cell) : contestRoute(folder, cell);
  const openCell = (cell: MatrixCell | null, item?: string) =>
    onNavigate(cellRoute(cell && { year: cell.year, round: cell.round, grade: cell.grade, item }));
  // The cell beside the table, found again in each new table (after marking it held, say).
  const open: MatrixCell | null = openKey ? matrix.cells[openKey] ?? null : null;
  const [panelWidth, setPanelWidth] = useState(() => readPreference(panelWidthKey, 520));
  const layout = useRef<HTMLDivElement>(null);
  const [compareHost, setCompareHost] = useState<HTMLDivElement | null>(null);
  const years = focus ? matrix.years.filter(year => Object.values(matrix.cells).some(cell => cell.year === year
    && (cell.status === "available" || cell.status === "missing" || cell.duplicate))) : matrix.years;
  const column = open && matrix.columns.find(item => item.round === open.round && item.grade === open.grade);
  const slot = open && column ? [folder, roundTitle(open.round), (column.topicId && titles.get(column.topicId)) || gradeTitle(open.grade), open.year].join(" · ") : "";
  // Papers with no year or grade belong to no level: listed on the contest's own table only.
  const unplaced = scope ? [] : matrix.unplaced.files;
  const unplacedQuizzes = scope ? [] : matrix.unplaced.quizzes;
  return <section className="contest-structure-section">
    {!started && <p className="contest-coverage-hint">{fill(copy.notStartedHint, { name: folder })}</p>}
    <div className="contest-structure-summary">
      {(["done", "available", "missing"] as const).map(status => totals[status] > 0 &&
        <ui.StatusBadge key={status} tone={matrixTones[status]}>{fill(text.total[status], { count: totals[status] })}</ui.StatusBadge>)}
      {totals.duplicate > 0 && <ui.StatusBadge tone="warning">{fill(text.total.duplicate, { count: totals.duplicate })}</ui.StatusBadge>}
      {unplaced.length > 0 && <ui.StatusBadge tone="neutral">{fill(text.total.unplaced, { count: unplaced.length })}</ui.StatusBadge>}
    </div>
    {/* A comparison of the open cell's quizzes and copies, shown here in place of the table while it is open. */}
    <div ref={setCompareHost} className="contest-compare-host" />
    <div ref={layout} className={`source-site-files-layout${open ? " has-panel" : ""}`}
      style={open ? { "--source-file-panel-width": `${panelWidth}px` } as CSSProperties : undefined}>
      <div className="contest-cell-table">{matrix.columns.length > 0
        ? <ContestMatrixGrid folder={folder} matrix={matrix} years={years} titles={titles} copy={copy} roundName={roundTitle} selectedKey={openKey}
          selectedItem={selection?.item} onOpen={(cell, item) => openCell(cell, item)} />
        : <ui.EmptyState scope="section" title={text.noTable} />}</div>
      {open && <ui.ResizeHandle ariaLabel={text.resize} value={panelWidth} min={360}
        max={(layout.current?.clientWidth ?? 1200) - 360} onChange={setPanelWidth} onCommit={width => writePreference(panelWidthKey, width)} />}
      {open && <ContestCellPanel key={open.key} cell={open} slot={slot} topicId={column?.topicId} folder={folder} copy={copy} coverage={coverageCopy}
        sourceCopy={sourceCopy} compareHost={compareHost} onNavigate={onNavigate} chosen={selection?.item} onChoose={item => openCell(open, item)} onClose={() => openCell(null)}
        onHeld={started && open.slots.length ? held => onSetHeld(open.slots, held) : undefined}
        onMark={onMark} onDistinct={onDistinct} onConverting={onConverting} />}
    </div>
    <MatrixLegend copy={text} />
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
  </section>;
}
