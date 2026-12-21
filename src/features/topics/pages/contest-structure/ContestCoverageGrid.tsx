import type { CSSProperties } from "react";
import { RotateCcw } from "lucide-react";
import * as ui from "../../../../shared/ui";
import { coverageCellKey, type ContestCoverage, type CoverageCell } from "../../domain/contest-coverage";
import type { CatalogFile, SourceCandidate } from "../../domain/contest-source-candidates";
import { sourceOnlyFiles, type GridColumn } from "../../domain/contest-grid";
import { coverageTones, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";

/** What a cell asks the page to open. */
export type GridAction =
  | { kind: "missing" | "compare"; cell: CoverageCell }
  | { kind: "sources"; title: string; files: CatalogFile[] }
  | { kind: "open"; route: string }
  | { kind: "expect"; cell: CoverageCell };

/** The paper count when there are several, ✓, ✕ (↓ when a source has the paper, ? when only undated ones may) or –. */
function cellMark(cell: CoverageCell, candidates: SourceCandidate[] | undefined) {
  if (cell.quizzes.length > 1) return String(cell.quizzes.length);
  if (cell.status === "have") return "✓";
  if (cell.status !== "missing") return "–";
  return candidates?.some(file => file.match === "exact") ? "↓" : candidates?.length ? "?" : "✕";
}

function Slot({ cell, candidates, label, copy, onAction }: {
  cell: CoverageCell; candidates?: SourceCandidate[]; label: string; copy: CoverageCopy; onAction(action: GridAction): void;
}) {
  const quizzes = [...cell.quizzes, ...cell.extras];
  const title = [label, copy.status[cell.status], ...quizzes.map(quiz => quiz.title)].join("\n");
  const content = cellMark(cell, candidates);
  const tone = cell.status === "missing" && candidates?.some(file => file.match === "exact") ? "primary" : coverageTones[cell.status];
  if (cell.status === "not-held") return <ui.ActionMenu label={label} items={[{ id: "expected", label: copy.markExpected, icon: RotateCcw, onSelect: () => onAction({ kind: "expect", cell }) }]}
    renderTrigger={props => <button type="button" {...props} title={title}
      className={`ui-status-badge ui-status-badge-${tone} ui-status-badge-clickable contest-coverage-slot`}>{content}</button>} />;
  const open = cell.status === "missing" ? () => onAction({ kind: "missing", cell })
    : quizzes.length > 1 ? () => onAction({ kind: "compare", cell })
    : quizzes[0]?.route ? () => onAction({ kind: "open", route: quizzes[0].route! }) : undefined;
  return <ui.StatusBadge tone={tone} className="contest-coverage-slot" ariaLabel={title} title={title} onClick={open}>{content}</ui.StatusBadge>;
}

export function GridLegend({ copy, structure }: { copy: CoverageCopy; structure: StructureCopy }) {
  const sample = (tone: ui.StatusBadgeTone, mark: string, text: string) =>
    <span><ui.StatusBadge tone={tone} className="contest-coverage-slot">{mark}</ui.StatusBadge>{text}</span>;
  return <div className="contest-coverage-legend">
    {sample("success", "✓", copy.legend.have)}
    {sample("warning", "2", copy.legend.duplicate)}
    {sample("primary", "↓", copy.legend.found)}
    {sample("danger", "?", copy.legend.foundUndated)}
    {sample("danger", "✕", copy.legend.missing)}
    {sample("neutral", "–", copy.legend.notHeld)}
    {sample("warning", "S", structure.legendSourceOnly)}
  </div>;
}

const yearWidth = 80;
/** The least a quiz column gets: room for its level's name and a mark. */
const slotWidth = 112;

/** "grade-3" → "Grade 3": a level only the source sites have. */
const slugTitle = (slug: string) => slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/** One contest's table: a row per year; columns grouped by round, then level (then region, where the contest has several). */
export function ContestCoverageGrid({ folder, coverage, columns, years, titles, focus, copy, structure, roundName, onAction }: {
  folder: string; coverage: ContestCoverage; columns: GridColumn[]; years: number[]; titles: Map<string, string>; focus: boolean;
  copy: CoverageCopy; structure: StructureCopy; roundName(round: string): string; onAction(action: GridAction): void;
}) {
  const cells = new Map(coverage.cells.map(cell => [coverageCellKey(cell.level, cell.year, cell.region, cell.round), cell]));
  const candidates = coverage.sources?.cells ?? {};
  const levelTitle = (column: GridColumn) => column.level.topicId ? titles.get(column.level.topicId) ?? column.level.topicId : slugTitle(column.level.slug);
  const empty = <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
  const render = (column: GridColumn, year: number) => {
    const name = [folder, levelTitle(column), year, coverage.rounds.length > 1 ? roundName(column.round) : column.round, column.region].filter(Boolean).join(" · ");
    if (!column.level.topicId) {
      const files = sourceOnlyFiles(coverage, column.level.slug, year);
      if (!files.length) return empty;
      const label = fill(structure.sourceOnlyCell, { count: files.length });
      return <ui.StatusBadge tone="warning" className="contest-coverage-slot" ariaLabel={label} title={label}
        onClick={() => onAction({ kind: "sources", title: name, files })}>{`S${files.length}`}</ui.StatusBadge>;
    }
    const key = coverageCellKey(column.level.topicId, year, column.region, column.round);
    const cell = cells.get(key);
    if (!cell || (cell.status === "not-expected" && !cell.extras.length) || (focus && cell.status !== "missing" && cell.status !== "duplicate")) return empty;
    return <Slot cell={cell} candidates={candidates[key]} label={name} copy={copy} onAction={onAction} />;
  };
  // Headers group by round, then level; with several regions each level spans a column per region.
  const regions = coverage.regions.length > 1;
  const header = (column: GridColumn) => {
    if (!column.level.topicId) return { groups: [{ key: "source", title: structure.noTopic }], title: levelTitle(column) };
    const round = { key: `round:${column.round}`, title: roundName(column.round) };
    return regions
      ? { groups: [round, { key: `level:${column.level.key}`, title: levelTitle(column) }], title: column.region }
      : { groups: [round], title: levelTitle(column) };
  };
  // Each quiz column keeps its width: past the page's width the table scrolls, the year column staying in place.
  const tableWidth = yearWidth + columns.length * slotWidth;
  return <div className="contest-coverage-grid" style={{ "--contest-grid-width": `${tableWidth}px` } as CSSProperties}>
    <ui.DataTable<number> horizontalScroll rows={years} rowKey={year => String(year)} ariaLabel={fill(structure.tableLabel, { contest: folder })}
      emptyText={structure.noProblems} emptyScope="section" columns={[
        { key: "year", title: copy.year, width: yearWidth, className: "contest-coverage-year", render: year => <strong>{year}</strong> },
        ...columns.map(column => ({ key: column.key, ...header(column), align: "center" as const, width: slotWidth,
          render: (year: number) => render(column, year) })),
      ]} />
  </div>;
}
