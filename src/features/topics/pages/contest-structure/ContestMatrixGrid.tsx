import type { CSSProperties } from "react";
import * as ui from "../../../../shared/ui";
import { matrixCellKey, type ContestMatrix, type MatrixCell, type MatrixColumn, type MatrixStatus } from "../../domain/contest-matrix";
import { fill } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";

export const matrixTones: Record<MatrixStatus, ui.StatusBadgeTone> = {
  done: "success", available: "primary", missing: "danger", "not-held": "neutral", none: "neutral",
};

/** ✓ (with the count when several papers), ↓ converted/found, ✕, –; "×" marks a paper held twice. */
function cellMark(cell: MatrixCell): string {
  const converted = cell.papers.filter(paper => paper.quizzes.length).length;
  const mark = cell.status === "done" ? `✓${Math.max(cell.papers.length, cell.quizzes.length) > 1 ? ` ${Math.max(cell.papers.length, cell.quizzes.length)}` : ""}`
    : cell.status === "available" ? `↓ ${converted}/${cell.papers.length}`
    : cell.status === "missing" ? "✕" : "–";
  return cell.duplicate ? `${mark} ×` : mark;
}

export function MatrixLegend({ copy }: { copy: StructureCopy["matrix"] }) {
  const sample = (tone: ui.StatusBadgeTone, mark: string, text: string) =>
    <span><ui.StatusBadge tone={tone} className="contest-coverage-slot">{mark}</ui.StatusBadge>{text}</span>;
  return <div className="contest-coverage-legend">
    {sample("success", "✓", copy.legend.done)}
    {sample("primary", "↓ 1/2", copy.legend.available)}
    {sample("danger", "✕", copy.legend.missing)}
    {sample("warning", "✓ ×", copy.legend.duplicate)}
    {sample("neutral", "–", copy.legend.notHeld)}
  </div>;
}

const yearWidth = 80;
const slotWidth = 104;

/** "grade-3" → "Grade 3", "pre-ecolier" → "Pre Ecolier". */
export const gradeTitle = (slug: string) => slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/**
 * A contest by year (rows) and round, then grade (columns). A cell's mark tells whether its papers are converted,
 * found but not converted, missing or held twice; clicking it opens its papers, their copies and quizzes.
 */
export function ContestMatrixGrid({ folder, matrix, years, titles, copy, roundName, selectedKey, onOpen }: {
  folder: string; matrix: ContestMatrix; years: number[]; titles: Map<string, string>; copy: StructureCopy;
  roundName(round: string): string; selectedKey?: string | null; onOpen(cell: MatrixCell): void;
}) {
  const title = (column: MatrixColumn) => (column.topicId && titles.get(column.topicId)) || gradeTitle(column.grade);
  const render = (column: MatrixColumn, year: number) => {
    const cell = matrix.cells[matrixCellKey(column.round, column.grade, year)];
    if (!cell) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
    const label = [folder, roundName(column.round), title(column), year, copy.matrix.status[cell.status]].join(" · ");
    return <ui.StatusBadge tone={cell.duplicate && cell.status !== "missing" ? "warning" : matrixTones[cell.status]} className={`contest-coverage-slot${cell.key === selectedKey ? " is-selected" : ""}`}
      ariaLabel={label} title={label} onClick={() => onOpen(cell)}>{cellMark(cell)}</ui.StatusBadge>;
  };
  const tableWidth = yearWidth + matrix.columns.length * slotWidth;
  return <div className="contest-coverage-grid" style={{ "--contest-grid-width": `${tableWidth}px` } as CSSProperties}>
    <ui.DataTable<number> horizontalScroll rows={years} rowKey={year => String(year)} ariaLabel={fill(copy.tableLabel, { contest: folder })}
      emptyText={copy.noProblems} emptyScope="section" columns={[
        { key: "year", title: copy.matrix.year, width: yearWidth, className: "contest-coverage-year", render: year => <strong>{year}</strong> },
        ...matrix.columns.map(column => ({ key: column.key, groups: [{ key: `round:${column.round}`, title: roundName(column.round) }],
          title: title(column), align: "center" as const, width: slotWidth, render: (year: number) => render(column, year) })),
      ]} />
  </div>;
}
