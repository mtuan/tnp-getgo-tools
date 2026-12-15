/** `loading` marks a crumb whose label comes from content the page is still loading (a quiz name). */
export type V2RouteBreadcrumb = { label: string; route?: string; loading?: boolean };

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
  jobs: string;
  /** The Firebase Dev and Prod pages. */
  dev: string;
  prod: string;
};

const sitesRoot = "/v2/topics/source-sites";
const sourcesRoot = "/v2/topics/source-pdfs";
const contentV3Root = "/v2/topics/content-v3";
/** Firebase Dev and Prod: the page itself, then its Content V3 folders by content path. */
const environmentRoot = (pathname: string) => pathname.match(/^\/v2\/environments\/(development|production)(?=\/|$)/)?.[0];

const under = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);
const segments = (pathname: string, root: string) => pathname.slice(root.length).split("/").filter(Boolean).map(decodeURIComponent);
const folderCrumbs = (root: string, folders: string[]) => folders.map((label, index) => ({
  label,
  route: `${root}/${folders.slice(0, index + 1).map(encodeURIComponent).join("/")}`,
}));

/** The sidebar section a v2 route belongs to: the first crumb of every page, never a link (sections have no page). */
function sidebarSection(pathname: string, labels: V2RouteLabels): V2RouteBreadcrumb[] {
  if (pathname === "/v2/web" || pathname === "/v2/ios" || pathname === "/v2/android") return [{ label: labels.development }];
  if (under(pathname, "/v2/topics")) return [{ label: labels.content }];
  if (under(pathname, "/v2/environments")) return [{ label: labels.firebase }];
  if (under(pathname, "/v2/jobs") || under(pathname, "/v2/configs")) return [{ label: labels.system }];
  return [];
}

/**
 * The parent crumbs of a v2 route. One rule for every page, following the sidebar:
 *   GetGo Tools › <sidebar section> › <sidebar page, a link when you are below it> › <sub-pages> › <title>
 * The route header puts them between "GetGo Tools" and the page's own title, so a page never names its own
 * ancestors. The Quizzes (V3) and V2 topic pages add the crumbs below their page themselves, because those labels
 * come from the loaded content; they follow the same shape.
 */
export function v2RouteAncestors(route: string, labels: V2RouteLabels): V2RouteBreadcrumb[] {
  const pathname = new URL(route, "app://getgo").pathname.replace(/\/+$/, "") || "/";
  const section = sidebarSection(pathname, labels);
  const page = (root: string, label: string, folders: string[] = []) => pathname === root
    ? section
    : [...section, { label, route: root }, ...folderCrumbs(root, folders)];
  if (under(pathname, sitesRoot)) return page(sitesRoot, labels.sourceSites);
  if (under(pathname, sourcesRoot)) return page(sourcesRoot, labels.sourcePdfs, segments(pathname, sourcesRoot).slice(0, -1));
  if (pathname.startsWith("/v2/topics/") && !under(pathname, contentV3Root) && pathname !== "/v2/topics/access")
    return [...section, { label: labels.topics, route: "/v2/topics/content" }];
  if (under(pathname, "/v2/jobs")) return page("/v2/jobs", labels.jobs);
  const environment = environmentRoot(pathname);
  if (environment) {
    // Tabs (?tab=) are the page itself; Content V3 folders of the Quizzes tab, or a configuration's editor
    // (?tab=configurations), follow in the path.
    const folders = segments(pathname, environment);
    if (!folders.length) return section;
    const environmentLabel = environment.endsWith("production") ? labels.prod : labels.dev;
    if (new URL(route, "app://getgo").searchParams.get("tab") === "configurations")
      return [...section, { label: environmentLabel, route: `${environment}?tab=configurations` }];
    const quizzesTab = (crumb: { label: string; route: string }) => ({ ...crumb, route: `${crumb.route}?tab=quizzes` });
    return [...section, quizzesTab({ label: environmentLabel, route: environment }),
      ...folderCrumbs(environment, folders.slice(0, -1)).map(quizzesTab)];
  }
  return section;
}

/** The whole trail shown in the shell header while a page has not registered its own header yet. */
export function v2RouteBreadcrumbs(route: string, currentLabel: string, labels: V2RouteLabels): V2RouteBreadcrumb[] {
  const pathname = new URL(route, "app://getgo").pathname;
  if (under(pathname, contentV3Root)) {
    const raw = pathname.slice(contentV3Root.length).split("/").filter(Boolean);
    const marker = raw.indexOf("quizzes");
    const folders = raw.slice(0, marker >= 0 ? marker : raw.length).map(decodeURIComponent);
    const trail = [{ label: labels.content }, { label: labels.quizzes, route: contentV3Root }, ...folderCrumbs(contentV3Root, folders)];
    return marker >= 0 ? [...trail, { label: "", loading: true }] : trail;
  }
  const ancestors = v2RouteAncestors(route, labels);
  if (under(pathname, sitesRoot) && segments(pathname, sitesRoot).length) return [...ancestors, { label: segments(pathname, sitesRoot)[0] }];
  if (under(pathname, sourcesRoot) && segments(pathname, sourcesRoot).length) return [...ancestors, { label: segments(pathname, sourcesRoot).at(-1)! }];
  const environment = environmentRoot(pathname);
  if (environment && segments(pathname, environment).length) return [...ancestors, { label: segments(pathname, environment).at(-1)! }];
  return [...ancestors, { label: currentLabel }];
}
