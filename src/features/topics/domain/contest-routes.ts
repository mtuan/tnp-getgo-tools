import { matrixCellKey } from "./contest-matrix.js";

export const contestsRoute = "/v2/topics/contests";

/** A cell of a contest's table, as its route names it, and the quiz or copy its panel shows. */
export interface ContestCellSelection {
  year: number; round: string; grade: string; item?: string;
  /** The cell's comparison is open, with these items (`compare=all`: none named, the default ones). */
  compare?: string[];
}

/**
 * The cell a contest's route opens: `?year=2019&round=Pre-NE&grade=grade-5&item=<key>`, readable so it can be pasted
 * to point at a cell. The main round names no round.
 */
export function contestCellFromRoute(route: string): (ContestCellSelection & { key: string }) | null {
  const params = new URL(route, "app://getgo").searchParams;
  const year = Number(params.get("year"));
  const grade = params.get("grade");
  if (!Number.isInteger(year) || !year || !grade) return null;
  const round = params.get("round") ?? "";
  const item = params.get("item") || undefined;
  const compare = params.getAll("compare");
  return { year, round, grade, key: matrixCellKey(round, grade, year), ...(item ? { item } : {}),
    ...(compare.length ? { compare: compare.filter(key => key !== "all") } : {}) };
}

/** `route` (keeping its other params, such as a folder page's ?tab=coverage) with the cell it opens, or none. */
export function withContestCell(route: string, cell?: ContestCellSelection | null): string {
  const [path, query = ""] = route.split("?");
  const params = new URLSearchParams(query);
  for (const name of ["year", "round", "grade", "item", "compare"]) params.delete(name);
  if (cell) {
    params.set("year", String(cell.year));
    if (cell.round) params.set("round", cell.round);
    params.set("grade", cell.grade);
    if (cell.item) params.set("item", cell.item);
    if (cell.compare) for (const key of cell.compare.length ? cell.compare : ["all"]) params.append("compare", key);
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

/** A contest's route, with the cell its panel shows and the quiz or copy chosen there. */
export function contestRoute(folder: string, cell?: ContestCellSelection | null): string {
  return withContestCell(`${contestsRoute}/${encodeURIComponent(folder)}`, cell);
}

/** The Contests page's own tab: `?tab=schedule` on the list; a contest's route has none. */
export function contestsTab(route: string): "contests" | "schedule" {
  const url = new URL(route, "app://getgo");
  const list = url.pathname.replace(/\/+$/, "") === contestsRoute && !url.searchParams.get("contest");
  return list && url.searchParams.get("tab") === "schedule" ? "schedule" : "contests";
}
