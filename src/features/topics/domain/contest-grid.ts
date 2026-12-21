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

const needsWork = (cell: CoverageCell) => cell.status === "missing" || cell.status === "duplicate";

/**
 * The years (newest first) and levels the table shows. `focus`: only those with a missing or duplicated paper,
 * or a source paper of a level with no topic.
 */
export function gridShape(folder: string, coverage: ContestCoverage, focus: boolean): { levels: GridLevel[]; years: number[] } {
  const all = gridLevels(folder, coverage);
  const sourceYears = all.filter(level => !level.topicId)
    .flatMap(level => sourceOnlyFiles(coverage, level.slug).map(file => file.facts.year).filter((year): year is number => year !== undefined));
  const years = [...new Set([...coverage.years, ...sourceYears])].sort((a, b) => b - a);
  if (!focus) return { levels: all, years };
  const problem = (level: GridLevel, year?: number) => level.topicId
    ? coverage.cells.some(cell => cell.level === level.topicId && (year === undefined || cell.year === year) && needsWork(cell))
    : sourceOnlyFiles(coverage, level.slug, year).length > 0;
  const levels = all.filter(level => problem(level));
  return { levels, years: years.filter(year => levels.some(level => problem(level, year))) };
}
