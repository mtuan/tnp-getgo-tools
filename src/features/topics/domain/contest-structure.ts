import type { ContestCoverage, CoverageCell, CoverageQuiz, PlacedQuiz } from "./contest-coverage.js";
import { coverageCellKey } from "./contest-coverage.js";
import { levelSlug, type CatalogFile, type SourceCandidate } from "./contest-source-candidates.js";

export type StructureNodeKind = "contest" | "level" | "year" | "slot" | "unplaced";

export interface StructureCounts {
  have: number; missing: number; duplicate: number; notHeld: number; expected: number;
  /** Papers converted into quizzes. */
  quizzes: number;
  /** Source papers and compilations found on the source sites. */
  sources: number;
  /** Source papers of a level the contest has no topic for. */
  noTopic: number;
}

/**
 * One node of the contests tree: contest › level (grade or paper) › year › round and region. A year with one slot
 * is itself the leaf. A leaf carries its coverage cell; every node carries the source files under it.
 */
export interface StructureNode {
  key: string;
  kind: StructureNodeKind;
  label: string;
  /** The contest's content-v3 folder ("SEAMO"). */
  folder: string;
  /** The level's topic, absent for a level only the source sites have (ITMC Grade 3). */
  topicId?: string;
  year?: number;
  cell?: CoverageCell;
  quizzes: Array<PlacedQuiz | CoverageQuiz>;
  sources: CatalogFile[];
  /** Source files that could fill a missing leaf. */
  candidates?: SourceCandidate[];
  counts: StructureCounts;
  children?: StructureNode[];
}

const emptyCounts = (): StructureCounts => ({ have: 0, missing: 0, duplicate: 0, notHeld: 0, expected: 0, quizzes: 0, sources: 0, noTopic: 0 });

const papers = (file: CatalogFile) => file.facts.kind === "paper" || file.facts.kind === "compilation";

function sum(children: StructureNode[], sources: CatalogFile[]): StructureCounts {
  const counts = emptyCounts();
  for (const child of children) for (const key of Object.keys(counts) as Array<keyof StructureCounts>)
    if (key !== "sources") counts[key] += child.counts[key];
  counts.sources = sources.length;
  return counts;
}

function leafCounts(cell: CoverageCell | undefined, sources: CatalogFile[], noTopic: boolean): StructureCounts {
  const counts = emptyCounts();
  counts.sources = sources.length;
  if (noTopic) { counts.noTopic = sources.filter(file => file.facts.kind === "paper").length; return counts; }
  if (!cell) return counts;
  counts.quizzes = cell.quizzes.length;
  if (cell.status === "have") counts.have = 1;
  if (cell.status === "missing") counts.missing = 1;
  if (cell.status === "duplicate") counts.duplicate = 1;
  if (cell.status === "not-held") counts.notHeld = 1;
  if (cell.status !== "not-expected" && cell.status !== "not-held") counts.expected = 1;
  return counts;
}

const kangarooLevels = ["pre-ecolier", "ecolier", "benjamin", "cadet", "junior", "student"];

/** Levels youngest first: grades by number, Kangaroo levels and SEAMO papers in their order, the rest by topic order. */
const levelOrder = (slug: string, order: number) => {
  const grade = /^grade-(\d+)$/.exec(slug)?.[1];
  if (grade) return Number(grade);
  const kangaroo = kangarooLevels.indexOf(slug);
  if (kangaroo >= 0) return kangaroo;
  const paper = /^paper-([a-f])$/.exec(slug)?.[1];
  return paper ? paper.charCodeAt(0) - 96 : 100 + order;
};

const shown = (cell: CoverageCell) => cell.status !== "not-expected" || cell.quizzes.length > 0 || cell.extras.length > 0;

/** "Inter · Pre-NE", or the main round's name when the slot has neither. */
const slotLabel = (cell: CoverageCell, mainRound: string) => [cell.region, cell.round || mainRound].filter(Boolean).join(" · ");

/**
 * The contest's tree. `levelTitle` names a level topic ("Grade 4"); `slugTitle` a level only sources have
 * ("grade-3" → "Grade 3"); `mainRound` names the main round where a year has several slots.
 */
export function contestStructure(folder: string, coverage: ContestCoverage, names: {
  contest: string; levelTitle(topicId: string): string; slugTitle(slug: string): string; mainRound: string; noYear: string;
}): StructureNode {
  const catalog = (coverage.sources?.catalog ?? []).filter(papers);
  const candidates = coverage.sources?.cells ?? {};
  const topicOf = new Map(coverage.levels.map(level => [levelSlug(level.topicId, folder), level.topicId]));
  const levelSources = (slug: string) => catalog.filter(file => file.facts.level === slug);
  const fits = (file: CatalogFile, cell: CoverageCell) => file.facts.year === cell.year && (file.facts.round ?? "") === cell.round
    && (!file.facts.region || !cell.region || file.facts.region === cell.region);
  const leaf = (key: string, kind: StructureNodeKind, label: string, cell: CoverageCell, sources: CatalogFile[]): StructureNode => ({
    key, kind, label, folder, topicId: cell.level, year: cell.year, cell, sources,
    quizzes: [...cell.quizzes, ...cell.extras],
    candidates: candidates[coverageCellKey(cell.level, cell.year, cell.region, cell.round)],
    counts: leafCounts(cell, sources, false),
  });
  const years = [...coverage.years].sort((a, b) => b - a);
  const topicLevel = (topicId: string): StructureNode => {
    const slug = levelSlug(topicId, folder);
    const sources = levelSources(slug);
    const children = years.flatMap(year => {
      const cells = coverage.cells.filter(cell => cell.level === topicId && cell.year === year && shown(cell));
      const yearKey = `${folder}/${topicId}/${year}`;
      if (!cells.length) return [];
      if (cells.length === 1) return [leaf(yearKey, "year", String(year), cells[0], sources.filter(file => fits(file, cells[0])))];
      const slots = cells.map(cell => leaf(`${yearKey}/${cell.region}|${cell.round}`, "slot", slotLabel(cell, names.mainRound), cell,
        sources.filter(file => fits(file, cell))));
      const yearSources = sources.filter(file => file.facts.year === year);
      return [{ key: yearKey, kind: "year" as const, label: String(year), folder, topicId, year, quizzes: [], sources: yearSources,
        counts: sum(slots, yearSources), children: slots }];
    });
    return { key: `${folder}/${topicId}`, kind: "level", label: names.levelTitle(topicId), folder, topicId, quizzes: [], sources,
      counts: sum(children, sources), children };
  };
  // A level the source sites have papers for but the contest has no topic for: its years, from the files.
  const sourceLevel = (slug: string): StructureNode => {
    const sources = levelSources(slug);
    const dated = [...new Set(sources.map(file => file.facts.year).filter((year): year is number => year !== undefined))].sort((a, b) => b - a);
    const children = dated.map(year => {
      const files = sources.filter(file => file.facts.year === year);
      return { key: `${folder}/${slug}/${year}`, kind: "year" as const, label: String(year), folder, year, quizzes: [], sources: files,
        counts: leafCounts(undefined, files, true) };
    });
    return { key: `${folder}/${slug}`, kind: "level", label: names.slugTitle(slug), folder, quizzes: [], sources,
      counts: { ...sum(children, sources), noTopic: sources.filter(file => file.facts.kind === "paper").length }, children };
  };
  const levels = [
    ...coverage.levels.map(level => ({ node: topicLevel(level.topicId), order: levelOrder(levelSlug(level.topicId, folder), level.order) })),
    ...[...new Set(catalog.map(file => file.facts.level).filter((slug): slug is string => Boolean(slug) && !topicOf.has(slug!)))]
      .map(slug => ({ node: sourceLevel(slug), order: levelOrder(slug, 1000) })),
  ].sort((a, b) => a.order - b.order || a.node.label.localeCompare(b.node.label, undefined, { numeric: true })).map(item => item.node);
  const unplaced: StructureNode[] = coverage.unplaced.length ? [{ key: `${folder}/unplaced`, kind: "unplaced", label: names.noYear, folder,
    quizzes: coverage.unplaced, sources: [], counts: { ...emptyCounts(), quizzes: coverage.unplaced.length } }] : [];
  const children = [...levels, ...unplaced];
  return { key: folder, kind: "contest", label: names.contest, folder, quizzes: [], sources: catalog, counts: sum(children, catalog), children };
}

/** The branches with something to do: a missing or duplicated paper, or source papers with no topic. */
export function problemsOnly(node: StructureNode): StructureNode | null {
  const needsWork = node.counts.missing + node.counts.duplicate + node.counts.noTopic > 0;
  if (!node.children) return needsWork ? node : null;
  const children = node.children.map(problemsOnly).filter((child): child is StructureNode => Boolean(child));
  return children.length ? { ...node, children } : null;
}
