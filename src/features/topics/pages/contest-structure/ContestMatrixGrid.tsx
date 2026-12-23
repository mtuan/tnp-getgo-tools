import type { CSSProperties } from "react";
import * as ui from "../../../../shared/ui";
import { matrixBadges, matrixCellKey, type ContestMatrix, type MatrixCell, type MatrixColumn, type MatrixStatus } from "../../domain/contest-matrix";
import { fill } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";

export const matrixTones: Record<MatrixStatus, ui.StatusBadgeTone> = {
  done: "success", available: "primary", missing: "danger", "not-held": "neutral", none: "neutral",
};

export function MatrixLegend({ copy }: { copy: StructureCopy["matrix"] }) {
  const sample = (tone: ui.StatusBadgeTone, mark: string, text: string) =>
    <span><ui.StatusBadge tone={tone} className="contest-coverage-slot">{mark}</ui.StatusBadge>{text}</span>;
  return <div className="contest-coverage-legend">
    {sample("success", "Euro", copy.legend.converted)}
    {sample("warning", "Inter", copy.legend.notConverted)}
    <span><span className="contest-coverage-slot is-empty is-sample" />{copy.legend.nothing}</span>
    <span><span className="contest-coverage-swatch is-attention" />{copy.legend.attention}</span>
    <span><span className="contest-coverage-swatch is-missing" />{copy.legend.missingCell}</span>
    <span><span className="contest-coverage-swatch">–</span>{copy.legend.notHeld}</span>
  </div>;
}

const yearWidth = 80;
const slotWidth = 132;

/** "grade-3" → "Grade 3", "pre-ecolier" → "Pre Ecolier". */
export const gradeTitle = (slug: string) => slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/**
 * A contest by year (rows) and round, then grade (columns). A cell lists its papers as badges (see `matrixBadges`);
 * clicking one opens it beside the table, clicking the cell opens the cell.
 */
export function ContestMatrixGrid({ folder, matrix, years, titles, copy, roundName, selectedKey, selectedItem, onOpen }: {
  folder: string; matrix: ContestMatrix; years: number[]; titles: Map<string, string>; copy: StructureCopy;
  roundName(round: string): string; selectedKey?: string | null; selectedItem?: string; onOpen(cell: MatrixCell, item?: string): void;
}) {
  const title = (column: MatrixColumn) => (column.topicId && titles.get(column.topicId)) || gradeTitle(column.grade);
  // A badge per paper, named by its country or region (else its exam number): green converted, orange not yet;
  // no badge, nothing found. A badge opens that quiz or PDF beside the table; the cell's blank space, the cell.
  const render = (column: MatrixColumn, year: number) => {
    const cell = matrix.cells[matrixCellKey(column.round, column.grade, year)];
    if (!cell) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
    const where = [folder, roundName(column.round), title(column), year].join(" · ");
    const badges = matrixBadges(cell);
    const names = badges.map(badge => badge.region || (badge.exam ? fill(copy.matrix.exam, { number: badge.exam }) : copy.matrix.unknownRegion));
    const open = cell.key === selectedKey;
    // The cell's colour: orange when a paper is not converted or two still need a decision, red when missing.
    const tint = cell.status === "missing" ? " is-missing" : cell.status === "available" || cell.duplicate ? " is-attention" : "";
    return <div className={`contest-coverage-badges${tint}${open && !selectedItem ? " is-selected" : ""}`} role="button" tabIndex={0}
      aria-label={`${where} · ${copy.matrix.status[cell.status]}`} title={`${where} · ${copy.matrix.status[cell.status]}`}
      onClick={() => onOpen(cell)} onKeyDown={event => { if (event.key === "Enter") onOpen(cell); }}>
      {badges.map((badge, index) => <ui.StatusBadge key={badge.item} tone={badge.converted ? "success" : "warning"}
        className={`contest-coverage-slot${open && selectedItem === badge.item ? " is-selected" : ""}`}
        title={`${names[index]} · ${badge.converted ? copy.matrix.convertedTo.replace("{title}", badge.title) : `${copy.matrix.notConverted} · ${badge.title}`}`}
        onClick={() => onOpen(cell, badge.item)}>{names[index]}</ui.StatusBadge>)}
      {cell.status === "not-held" && <span className="contest-coverage-not-held">–</span>}
    </div>;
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
