import { lastMarketContest } from "./last-market-contest.js";

/** The local Market preview: /v2/topics/market/<contest>?grade=&round=[&quiz=]. */
export const marketRoot = "/v2/topics/market";
const contestsRoot = "/v2/topics/contests";

/** A contest's Market preview, with the grade and round chosen and the quiz opened there. */
export function marketRoute(folder: string, query: { grade?: string; round?: string; quiz?: string } = {}): string {
  const chosen = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
  return `${marketRoot}/${encodeURIComponent(folder)}${chosen ? `?${chosen}` : ""}`;
}

const segmentBelow = (root: string, pathname: string) => pathname.startsWith(`${root}/`)
  ? pathname.slice(root.length).split("/").filter(Boolean)[0] : undefined;

/** The contest a Market preview route shows. */
export function marketFolder(route: string): string {
  const segment = segmentBelow(marketRoot, new URL(route, "app://getgo").pathname);
  try { return segment ? decodeURIComponent(segment) : ""; } catch { return segment ?? ""; }
}

/**
 * Where a route that names no contest leads (the sidebar link: the last contest previewed), and a contest page's
 * former ?tab=market. Null for every other route.
 */
export function marketRedirect(route: string, last: () => string = lastMarketContest): string | null {
  const url = new URL(route, "app://getgo");
  if (url.pathname.replace(/\/+$/, "") === marketRoot) return marketRoute(last());
  const contest = segmentBelow(contestsRoot, url.pathname);
  if (!contest || url.searchParams.get("tab") !== "market") return null;
  url.searchParams.delete("tab");
  return `${marketRoot}/${contest}${url.search}`;
}
