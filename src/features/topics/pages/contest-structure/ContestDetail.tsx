import { useMemo, useState } from "react";
import * as ui from "../../../../shared/ui";
import type { ContestCoverage, CoverageCell } from "../../domain/contest-coverage";
import { contestMatrix, matrixTotals, type MatrixCell } from "../../domain/contest-matrix";
import { fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import { V3CoverageSourceFiles } from "../quiz-manager/V3CoverageSourceFiles";
import { ContestCellDialog } from "./ContestCellDialog";
import { ContestMatrixGrid, MatrixLegend, gradeTitle, matrixTones } from "./ContestMatrixGrid";
import type { StructureCopy } from "./StructureSourcesDialog";

/**
 * One contest: how much of it is converted, its table of years by round and grade, then the papers whose year or
 * grade could not be read. `focus`: only the years with a paper to convert, missing or held twice.
 */
export function ContestDetail({ folder, coverage, started, focus, titles, copy, coverageCopy, roundName, onNavigate, onSetHeld }: {
  folder: string; coverage: ContestCoverage; started: boolean; focus: boolean; titles: Map<string, string>;
  copy: StructureCopy; coverageCopy: CoverageCopy; roundName(round: string): string; onNavigate(route: string): void;
  onSetHeld(slots: CoverageCell[], held: boolean): Promise<void>;
}) {
  const text = copy.matrix;
  const matrix = useMemo(() => contestMatrix(folder, coverage), [folder, coverage]);
  // Papers that name no round sit in the main round; where the contest's rounds are all named (TIMO's Pre-NE, Heat,
  // Final) and no folder says it has a main round, that column is the papers whose round is not known.
  const unknownRound = !coverage.cells.some(cell => cell.round === "") && matrix.columns.some(item => item.round !== "");
  const roundTitle = (round: string) => round === "" && unknownRound ? text.unknownRound : roundName(round);
  const totals = matrixTotals(matrix);
  const [open, setOpen] = useState<MatrixCell | null>(null);
  const years = focus ? matrix.years.filter(year => Object.values(matrix.cells).some(cell => cell.year === year
    && (cell.status === "available" || cell.status === "missing" || cell.duplicate))) : matrix.years;
  const column = open && matrix.columns.find(item => item.round === open.round && item.grade === open.grade);
  const slot = open && column ? [folder, roundTitle(open.round), (column.topicId && titles.get(column.topicId)) || gradeTitle(open.grade), open.year].join(" · ") : "";
  const unplaced = matrix.unplaced.files;
  return <section className="contest-structure-section">
    {!started && <p className="contest-coverage-hint">{fill(copy.notStartedHint, { name: folder })}</p>}
    <div className="contest-structure-summary">
      {(["done", "available", "missing"] as const).map(status => totals[status] > 0 &&
        <ui.StatusBadge key={status} tone={matrixTones[status]}>{fill(text.total[status], { count: totals[status] })}</ui.StatusBadge>)}
      {totals.duplicate > 0 && <ui.StatusBadge tone="warning">{fill(text.total.duplicate, { count: totals.duplicate })}</ui.StatusBadge>}
      {unplaced.length > 0 && <ui.StatusBadge tone="neutral">{fill(text.total.unplaced, { count: unplaced.length })}</ui.StatusBadge>}
    </div>
    {matrix.columns.length > 0
      ? <ContestMatrixGrid folder={folder} matrix={matrix} years={years} titles={titles} copy={copy} roundName={roundTitle} onOpen={setOpen} />
      : <ui.EmptyState scope="section" title={text.noTable} />}
    <MatrixLegend copy={text} />
    {(unplaced.length > 0 || matrix.unplaced.quizzes.length > 0) && <section className="contest-structure-unplaced">
      <h2>{text.unplacedTitle}</h2>
      <p className="contest-coverage-hint">{text.unplacedHint}</p>
      {unplaced.length > 0 && <V3CoverageSourceFiles rows={unplaced} copy={coverageCopy} ariaLabel={text.unplacedTitle} emptyText={copy.sourcesEmpty}
        status={{ title: coverageCopy.statusFilter, sortValue: file => file.status, render: file =>
          <ui.StatusBadge tone="neutral">{coverageCopy.catalogStatus[file.status]}</ui.StatusBadge> }} />}
      {matrix.unplaced.quizzes.length > 0 && <div className="v3-folder-entry-copy">
        {matrix.unplaced.quizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" disabled={!quiz.route}
          onClick={() => quiz.route && onNavigate(quiz.route)}>{quiz.title}</ui.Button>)}
      </div>}
    </section>}
    {open && <ContestCellDialog cell={open} slot={slot} topicId={column?.topicId} folder={folder} copy={copy} coverage={coverageCopy}
      onNavigate={onNavigate} onClose={() => setOpen(null)}
      onHeld={started && open.slots.length ? held => onSetHeld(open.slots, held) : undefined} />}
  </section>;
}
