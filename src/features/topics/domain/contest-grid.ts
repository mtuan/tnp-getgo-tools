import type { ContestCoverage, CoverageCell } from "./contest-coverage.js";
import { levelSlug, type CatalogFile } from "./contest-source-candidates.js";

/** A column of a contest's table: a level topic, or a level only the source sites have papers for (ITMC Grade 3). */
export interface GridLevel { key: string; slug: string; topicId?: string }

const kangarooLevels = ["pre-ecolier", "ecolier", "benjamin", "cadet", "junior", "student"];

/** Levels youngest first: grades by number, Kangaroo levels and SEAMO papers in their order, the rest by topic order. */
export function levelRank(slug: string, order: number): number {
  const grade = /^grade-(\d+)$/.exec(slug)?.[1];
  if (grade) return Number(grade);
  const kangaroo = kangarooLevels.indexOf(slug);
  if (kangaroo >= 0) return kangaroo;
  const paper = /^paper-([a-f])$/.exec(slug)?.[1];
  return paper ? paper.charCodeAt(0) - 96 : 100 + order;
}

const isPaper = (file: CatalogFile) => file.facts.kind === "paper" || file.facts.kind === "compilation";

/** The contest's source papers of a level it has no topic for, in one year or all. */
export function sourceOnlyFiles(coverage: ContestCoverage, slug: string, year?: number): CatalogFile[] {
  return (coverage.sources?.catalog ?? []).filter(file => file.status === "no-topic" && isPaper(file) && file.facts.level === slug
    && (year === undefined || file.facts.year === year));
}

export function gridLevels(folder: string, coverage: ContestCoverage): GridLevel[] {
  const topics = coverage.levels.map(level => ({ key: level.topicId, topicId: level.topicId, slug: levelSlug(level.topicId, folder), order: level.order }));
  const known = new Set(topics.map(level => level.slug));
  const sourceOnly = [...new Set((coverage.sources?.catalog ?? []).filter(file => file.status === "no-topic" && isPaper(file))
    .map(file => file.facts.level).filter((slug): slug is string => Boolean(slug) && !known.has(slug!)))]
    .map(slug => ({ key: `source:${slug}`, slug, order: 1000 }));
  return [...topics, ...sourceOnly].sort((a, b) => levelRank(a.slug, a.order) - levelRank(b.slug, b.order))
    .map(({ order: _order, ...level }) => level);
}

/** A round's name to show in the locale: its display name (its folder's, else the contest's standard one), else the round itself or "main". */
export function roundTitle(coverage: ContestCoverage, round: string, locale: "en" | "vi", mainRound: string): string {
  const title = coverage.roundTitles?.[round];
  return (locale === "vi" ? title?.vi ?? title?.en : title?.en ?? title?.vi) ?? (round || mainRound);
}

const needsWork = (cell: CoverageCell) => cell.status === "missing" || cell.status === "duplicate";
const counted = (cell: CoverageCell) => cell.status === "have" || cell.status === "duplicate" || cell.status === "missing";

/** A column of the table: one level in one round and region, or a level only the sources have. */
export interface GridColumn { key: string; level: GridLevel; round: string; region: string }

/** Per round ("" first): papers held (once or more) out of those expected, and how many are held twice. */
export function roundTotals(coverage: ContestCoverage): Array<{ round: string; have: number; expected: number; duplicate: number }> {
  return coverage.rounds.map(round => {
    const cells = coverage.cells.filter(cell => cell.round === round && counted(cell));
    return { round, expected: cells.length, have: cells.filter(cell => cell.status !== "missing").length,
      duplicate: cells.filter(cell => cell.status === "duplicate").length };
  }).filter(item => item.expected > 0);
}

/**
 * The columns and years (newest first) the table shows: every slot that holds or expects a paper, grouped by
 * round, then level (youngest first), then region; levels only the sources have come last. `focus`: only the
 * slots with a missing or duplicated paper, or a source paper of a level with no topic.
 */
export function gridShape(folder: string, coverage: ContestCoverage, focus: boolean): { columns: GridColumn[]; years: number[] } {
  const keep = (cell: CoverageCell) => focus ? needsWork(cell) : cell.status !== "not-expected" || cell.quizzes.length + cell.extras.length > 0;
  const columns: GridColumn[] = [];
  const years = new Set<number>();
  const levels = gridLevels(folder, coverage);
  for (const round of coverage.rounds) for (const level of levels) {
    if (!level.topicId) continue;
    for (const region of coverage.regions) {
      const cells = coverage.cells.filter(cell => cell.level === level.topicId && cell.round === round && cell.region === region && keep(cell));
      if (!cells.length) continue;
      columns.push({ key: `${level.key}|${region}|${round}`, level, round, region });
      cells.forEach(cell => years.add(cell.year));
    }
  }
  for (const level of levels.filter(item => !item.topicId)) {
    const files = sourceOnlyFiles(coverage, level.slug).filter(file => file.facts.year !== undefined);
    if (!files.length) continue;
    columns.push({ key: level.key, level, round: "", region: "" });
    files.forEach(file => years.add(file.facts.year!));
  }
  return { columns, years: [...years].sort((a, b) => b - a) };
}
