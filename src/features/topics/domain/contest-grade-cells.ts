import { coverageCellKey, type ContestCoverage, type CoverageCell, type CoverageCellStatus } from "./contest-coverage.js";
import type { SourceCandidate } from "./contest-source-candidates.js";

/** A grade's cell of a year and round, made of its regions' cells (Inter, Euro, Canada). */
export interface GradeCell extends CoverageCell { parts: CoverageCell[] }

/**
 * Status of a grade's slot over its regions: held when any region's paper is converted (duplicated when a region
 * holds the same paper twice), missing only when none is and one was expected. A region without its paper is
 * never missing on its own.
 */
function gradeStatus(parts: CoverageCell[]): CoverageCellStatus {
  if (parts.some(part => part.status === "duplicate")) return "duplicate";
  if (parts.some(part => part.status === "have")) return "have";
  if (parts.some(part => part.status === "missing")) return "missing";
  return parts.length && parts.every(part => part.status === "not-held") ? "not-held" : "not-expected";
}

/**
 * The coverage by grade, year and round, without a region breakdown: each grade's regions merge into one cell
 * that lists every quiz converted for it and every source paper that may fill it.
 */
export function coverageByGrade(coverage: ContestCoverage): ContestCoverage {
  if (coverage.regions.length <= 1 && coverage.regions[0] === "") return coverage;
  const groups = new Map<string, CoverageCell[]>();
  for (const cell of coverage.cells) {
    const key = coverageCellKey(cell.level, cell.year, "", cell.round);
    groups.set(key, [...groups.get(key) ?? [], cell]);
  }
  const totals = { have: 0, missing: 0, duplicate: 0, expected: 0 };
  const cells: GradeCell[] = [...groups.values()].map(parts => {
    const status = gradeStatus(parts);
    if (status === "have" || status === "duplicate" || status === "missing") totals.expected += 1;
    if (status === "have") totals.have += 1;
    if (status === "duplicate") totals.duplicate += 1;
    if (status === "missing") totals.missing += 1;
    const [first] = parts;
    return { level: first.level, year: first.year, region: "", round: first.round, status,
      quizzes: parts.flatMap(part => part.quizzes), extras: parts.flatMap(part => part.extras), parts };
  });
  const sources = coverage.sources && { ...coverage.sources, cells: mergedCandidates(coverage.sources.cells, cells) };
  return { ...coverage, regions: [""], cells, totals, ...(sources ? { sources } : {}) };
}

/** Each grade cell's source papers: its regions' candidates, each file (or exam of a file) once. */
function mergedCandidates(byRegion: Record<string, SourceCandidate[]>, cells: GradeCell[]): Record<string, SourceCandidate[]> {
  const merged: Record<string, SourceCandidate[]> = {};
  for (const cell of cells) {
    const seen = new Set<string>();
    const candidates = cell.parts.flatMap(part => byRegion[coverageCellKey(part.level, part.year, part.region, part.round)] ?? [])
      .filter(file => { const key = `${file.path ?? file.url}#${file.pages?.join("-") ?? ""}`; return !seen.has(key) && Boolean(seen.add(key)); });
    if (candidates.length) merged[coverageCellKey(cell.level, cell.year, "", cell.round)] = candidates;
  }
  return merged;
}
