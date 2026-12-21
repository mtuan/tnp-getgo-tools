import { RotateCcw } from "lucide-react";
import * as ui from "../../../../shared/ui";
import { coverageCellKey, type ContestCoverage, type CoverageCell } from "../../domain/contest-coverage";
import type { CatalogFile, SourceCandidate } from "../../domain/contest-source-candidates";
import { sourceOnlyFiles, type GridLevel } from "../../domain/contest-grid";
import { coverageTones, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type { StructureCopy } from "./StructureSourcesDialog";

/** What a cell asks the page to open. */
export type GridAction =
  | { kind: "missing" | "compare"; cell: CoverageCell }
  | { kind: "sources"; title: string; files: CatalogFile[] }
  | { kind: "open"; route: string }
  | { kind: "expect"; cell: CoverageCell };

/** The short sub-column mark of a round: "Pre-NE" → "PN", "SEAMO X" → "SX", "Round 2" → "R2". */
export const roundMark = (round: string) => round.split(/[\s-]+/).map(word => /^\d+$/.test(word) ? word : word[0]?.toUpperCase() ?? "").join("");

/** The paper count when there are several, ✓, ✕ (↓ when a source has the paper, ? when only undated ones may) or –. */
function cellMark(cell: CoverageCell, candidates: SourceCandidate[] | undefined) {
  if (cell.quizzes.length > 1) return String(cell.quizzes.length);
  if (cell.status === "have") return "✓";
  if (cell.status !== "missing") return "–";
  return candidates?.some(file => file.match === "exact") ? "↓" : candidates?.length ? "?" : "✕";
}

function Slot({ cell, candidates, prefix, label, copy, onAction }: {
  cell: CoverageCell; candidates?: SourceCandidate[]; prefix: string; label: string; copy: CoverageCopy; onAction(action: GridAction): void;
}) {
  const quizzes = [...cell.quizzes, ...cell.extras];
  const title = [label, copy.status[cell.status], ...quizzes.map(quiz => quiz.title)].join("\n");
  const content = <>{prefix && <span className="contest-coverage-region">{prefix}</span>}{cellMark(cell, candidates)}</>;
  const tone = cell.status === "missing" && candidates?.some(file => file.match === "exact") ? "primary" : coverageTones[cell.status];
  if (cell.status === "not-held") return <ui.ActionMenu label={label} items={[{ id: "expected", label: copy.markExpected, icon: RotateCcw, onSelect: () => onAction({ kind: "expect", cell }) }]}
    renderTrigger={props => <button type="button" {...props} title={title}
      className={`ui-status-badge ui-status-badge-${tone} ui-status-badge-clickable contest-coverage-slot`}>{content}</button>} />;
  const open = cell.status === "missing" ? () => onAction({ kind: "missing", cell })
    : quizzes.length > 1 ? () => onAction({ kind: "compare", cell })
    : quizzes[0]?.route ? () => onAction({ kind: "open", route: quizzes[0].route! }) : undefined;
  return <ui.StatusBadge tone={tone} className="contest-coverage-slot" ariaLabel={title} title={title} onClick={open}>{content}</ui.StatusBadge>;
}

export function GridLegend({ copy, structure, coverage }: { copy: CoverageCopy; structure: StructureCopy; coverage: ContestCoverage }) {
  const sample = (tone: ui.StatusBadgeTone, mark: string, text: string) =>
    <span><ui.StatusBadge tone={tone} className="contest-coverage-slot">{mark}</ui.StatusBadge>{text}</span>;
  const regions = coverage.regions.filter(Boolean);
  const rounds = coverage.rounds;
  return <div className="contest-coverage-legend">
    {sample("success", "✓", copy.legend.have)}
    {sample("warning", "2", copy.legend.duplicate)}
    {sample("primary", "↓", copy.legend.found)}
    {sample("danger", "?", copy.legend.foundUndated)}
    {sample("danger", "✕", copy.legend.missing)}
    {sample("neutral", "–", copy.legend.notHeld)}
    {sample("warning", "S", structure.legendSourceOnly)}
    {regions.length > 1 && <span>{regions.map(region => `${region.slice(0, 1)} = ${region}`).join(" · ")}</span>}
    {rounds.length > 1 && <span>{rounds.map(round => round ? `${roundMark(round)} = ${round}` : `${copy.round}: ${copy.mainRound}`).join(" · ")}</span>}
  </div>;
}

/** One contest's table: a row per year, a column per level, a mark per region and round. */
export function ContestCoverageGrid({ folder, coverage, levels, years, titles, focus, copy, structure, onAction }: {
  folder: string; coverage: ContestCoverage; levels: GridLevel[]; years: number[]; titles: Map<string, string>; focus: boolean;
  copy: CoverageCopy; structure: StructureCopy; onAction(action: GridAction): void;
}) {
  const cells = new Map(coverage.cells.map(cell => [coverageCellKey(cell.level, cell.year, cell.region, cell.round), cell]));
  const candidates = coverage.sources?.cells ?? {};
  const regions = coverage.regions;
  const rounds = coverage.rounds;
  const slots = regions.flatMap(region => rounds.map(round => ({ region, round })));
  const title = (level: GridLevel) => level.topicId ? titles.get(level.topicId) ?? level.topicId
    : level.slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  const slot = (level: string, year: number, region: string, round: string, levelTitle: string) => {
    const key = coverageCellKey(level, year, region, round);
    const cell = cells.get(key);
    const hidden = !cell || (cell.status === "not-expected" && !cell.extras.length) || (focus && cell.status !== "missing" && cell.status !== "duplicate");
    if (hidden) return <span key={key} className="contest-coverage-slot is-empty" aria-hidden="true" />;
    const prefix = `${regions.length > 1 ? region.slice(0, 1) : ""}${rounds.length > 1 && round ? roundMark(round) : ""}`;
    const label = [folder, levelTitle, year, region, round].filter(Boolean).join(" · ");
    return <Slot key={key} cell={cell} candidates={candidates[key]} prefix={prefix} label={label} copy={copy} onAction={onAction} />;
  };
  const sourceOnly = (level: GridLevel, year: number, levelTitle: string) => {
    const files = sourceOnlyFiles(coverage, level.slug, year);
    if (!files.length) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
    const label = fill(structure.sourceOnlyCell, { count: files.length });
    return <ui.StatusBadge tone="warning" className="contest-coverage-slot" ariaLabel={label} title={label}
      onClick={() => onAction({ kind: "sources", title: [folder, levelTitle, year].join(" · "), files })}>{`S${files.length}`}</ui.StatusBadge>;
  };
  return <div className="contest-coverage-grid">
    <ui.DataTable<number> horizontalScroll rows={years} rowKey={year => String(year)} ariaLabel={fill(structure.tableLabel, { contest: folder })}
      emptyText={structure.noProblems} emptyScope="section" columns={[
        { key: "year", title: copy.year, width: 80, className: "contest-coverage-year", render: year => <strong>{year}</strong> },
        ...levels.map(level => {
          const levelTitle = title(level);
          return { key: level.key, title: level.topicId ? levelTitle : <span title={structure.noTopic}>{levelTitle} *</span>, align: "center" as const,
            width: level.topicId ? Math.max(slots.length * 52 + 16, 96) : 96, render: (year: number) => level.topicId
              ? <span className="contest-coverage-cell">{slots.map(item => slot(level.topicId!, year, item.region, item.round, levelTitle))}</span>
              : sourceOnly(level, year, levelTitle) };
        }),
      ]} />
  </div>;
}
