import { environmentOfPath, type EnvironmentTarget } from "./environments.js";
import { quizMarkerIndex } from "./quiz-route-marker.js";
/**
 * The one breadcrumb rule of every v2 page. The trail comes from the route alone:
 *
 *   GetGo Tools › <sidebar section> › <sidebar page> › <folder> › … › <item> › <sub-item>
 *
 * Each crumb below the sidebar page is one route segment, and links to that level. A page never builds crumbs:
 * it only names the crumbs it has loaded content for (`crumbLabels`, keyed by the crumb's route, see `crumbKey`)
 * and its own title, which names the last crumb. Sidebar sections and pages always keep their sidebar label.
 */
export type V2RouteBreadcrumb = {
  /** The crumb's route as `crumbKey` gives it: what a page names it by. */
  key: string;
  label: string;
  /** Where the crumb leads. Sidebar sections have no page, so no route. */
  route?: string;
  /** A sidebar section or page: its label is the sidebar's, never the page's title. */
  fixed?: boolean;
  /** Named after content the page is still loading (a quiz): a skeleton until the page names it. */
  loading?: boolean;
};

/** Sidebar labels the route hierarchy is named with. */
export type V2RouteLabels = {
  development: string;
  content: string;
  firebase: string;
  system: string;
  topics: string;
  quizzes: string;
  sourcePdfs: string;
  sourceSites: string;
  contests: string;
  market: string;
  jobs: string;
  configurations: string;
  /** Sidebar label of each environment page. */
  environments: Record<EnvironmentTarget, string>;
};

const contentV3Root = "/v2/topics/content-v3";
const contentV2Root = "/v2/topics/content";
const sourcesRoot = "/v2/topics/source-pdfs";
const sitesRoot = "/v2/topics/source-sites";
const contestsRoot = "/v2/topics/contests";
const marketRoot = "/v2/topics/market";

const parse = (route: string) => new URL(route, "app://getgo");
const decode = (segment: string) => { try { return decodeURIComponent(segment); } catch { return segment; } };
const encodePath = (segments: string[]) => segments.map(encodeURIComponent).join("/");

/**
 * The key a crumb is named by: its route's path, decoded, without query. A Dev or Prod quiz preview
 * (`?quiz=<id>`) is a level of its own, so it keeps that part.
 */
export function crumbKey(route: string): string {
  const url = parse(route);
  const path = url.pathname.replace(/\/+$/, "").split("/").map(decode).join("/") || "/";
  const quiz = url.searchParams.get("quiz");
  return quiz ? `${path}?quiz=${quiz}` : path;
}

const section = (label: string): V2RouteBreadcrumb => ({ key: `section:${label}`, label, fixed: true });
const sidebarPage = (route: string, label: string): V2RouteBreadcrumb => ({ key: crumbKey(route), label, route, fixed: true });
/** One crumb per segment below `root`, each linking to its own level (with `query`, such as a tab). */
const segmentCrumbs = (root: string, segments: string[], query = "", loading = false) => segments.map((label, index) => {
  const route = `${root}/${encodePath(segments.slice(0, index + 1))}`;
  return { key: crumbKey(route), label, route: `${route}${query}`, ...(loading ? { loading } : {}) };
});

/**
 * Content (V3 or V2) below its root: folders, then `quizzes/<quiz>/<question>/<editor>`. The words "quizzes" is
 * part of the quiz's route, not a level.
 */
function contentTrail(root: string, rest: string[]): V2RouteBreadcrumb[] {
  const marker = quizMarkerIndex(rest);
  const folders = marker >= 0 ? rest.slice(0, marker) : rest;
  const crumbs = segmentCrumbs(root, folders);
  if (marker < 0) return crumbs;
  const base = `${root}/${encodePath(folders)}/quizzes`;
  return [...crumbs, ...segmentCrumbs(base, rest.slice(marker + 1), "", true)];
}

/** The whole trail of a v2 route, its last crumb being the page itself (named `currentLabel` until the page names it). */
export function v2RouteTrail(route: string, currentLabel: string, labels: V2RouteLabels): V2RouteBreadcrumb[] {
  const url = parse(route);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const under = (root: string) => pathname === root || pathname.startsWith(`${root}/`);
  const rest = (root: string) => pathname.slice(root.length).split("/").filter(Boolean).map(decode);
  const current = (crumbs: V2RouteBreadcrumb[]) => crumbs.length
    ? crumbs
    : [{ key: crumbKey(route), label: currentLabel, route }];

  if (pathname === "/v2/web" || pathname === "/v2/ios" || pathname === "/v2/android")
    return [section(labels.development), sidebarPage(pathname, currentLabel)];

  if (under(contentV3Root))
    return [section(labels.content), sidebarPage(contentV3Root, labels.quizzes), ...contentTrail(contentV3Root, rest(contentV3Root))];
  if (under(sourcesRoot))
    return [section(labels.content), sidebarPage(sourcesRoot, labels.sourcePdfs), ...segmentCrumbs(sourcesRoot, rest(sourcesRoot))];
  if (under(sitesRoot))
    return [section(labels.content), sidebarPage(sitesRoot, labels.sourceSites), ...segmentCrumbs(sitesRoot, rest(sitesRoot))];
  if (under(contestsRoot))
    return [section(labels.content), sidebarPage(contestsRoot, labels.contests), ...segmentCrumbs(contestsRoot, rest(contestsRoot))];
  if (under(marketRoot)) {
    // /v2/topics/market/<contest>?grade=&round=[&quiz=]: the quiz opened there is a level below its contest.
    const quiz = url.searchParams.get("quiz");
    return [section(labels.content), sidebarPage(marketRoot, labels.market), ...segmentCrumbs(marketRoot, rest(marketRoot)),
      ...(quiz ? [{ key: crumbKey(route), label: quiz, route, loading: true }] : [])];
  }
  if (under(contentV2Root))
    return [section(labels.content), sidebarPage(contentV2Root, labels.topics), ...contentTrail(contentV2Root, rest(contentV2Root))];
  if (under("/v2/topics")) return [section(labels.content), ...current([])];

  const environment = environmentOfPath(pathname)?.root;
  const environmentTarget = environmentOfPath(pathname)?.target;
  if (environment) {
    // /v2/environments/<env>[/<content folders>]?tab=…[&quiz=<id>]. Tabs are the page itself. Below the Quizzes tab
    // come its Content V3 folders, then a synced quiz's preview; below Market, a contest, a grade and a
    // published quiz's preview; below Configurations, a configuration's editor.
    const tab = url.searchParams.get("tab") ?? (rest(environment).length ? "quizzes" : "firebase");
    const page = { ...sidebarPage(environment, labels.environments[environmentTarget!]), route: `${environment}?tab=${tab}` };
    const below = segmentCrumbs(environment, rest(environment), `?tab=${tab}`);
    const quiz = url.searchParams.get("quiz");
    const preview = quiz && (tab === "quizzes" || tab === "market")
      ? [{ key: crumbKey(`${environment}/${encodePath(rest(environment))}?quiz=${encodeURIComponent(quiz)}`), label: quiz, route, loading: true }]
      : [];
    return [section(labels.firebase), page, ...below, ...preview];
  }

  if (under("/v2/jobs")) return [section(labels.system), sidebarPage("/v2/jobs", labels.jobs), ...segmentCrumbs("/v2/jobs", rest("/v2/jobs"), "", true)];
  if (under("/v2/configs")) return [section(labels.system), sidebarPage("/v2/configs", labels.configurations), ...segmentCrumbs("/v2/configs", rest("/v2/configs"))];

  // The dashboard and the remaining single pages: just the page.
  return current([]);
}
