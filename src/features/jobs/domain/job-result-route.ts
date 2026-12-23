import type { BackgroundJob, BackgroundJobKind } from "../../../shared/domain/models.js";

type RouteFields = Pick<BackgroundJob, "kind" | "route" | "component" | "operation" | "target" | "aiOperation"> & {
  report?: { steps: ReadonlyArray<{ resultRoute?: string }> };
  /** Source site jobs: the sites they scan, read or download from. */
  scanSiteIds?: readonly string[]; read?: { siteIds: readonly string[] }; download?: { siteId: string };
};

/** A source site job that covers one site links to that site's page; several sites keep the list of all sites. */
function sourceSiteRoute(job: RouteFields): string | undefined {
  if (job.kind !== "source-pdf-sync") return undefined;
  const sites = [...new Set([...(job.scanSiteIds ?? []), ...(job.read?.siteIds ?? []), ...(job.download ? [job.download.siteId] : [])])];
  return sites.length === 1 ? `/v2/topics/source-sites/${encodeURIComponent(sites[0])}` : undefined;
}

/** A route on the jobs pages is not a result: the job page itself is where the user already is. */
const isJobsRoute = (route: string) => /^\/(v2\/)?jobs(\/|\?|$)/.test(route);

/**
 * The one route that covers every task result: the shared route when they are all the same page,
 * else the deepest folder they all sit in (a quiz list's `quizzes` segment is dropped, so it is the topic).
 */
function commonTaskRoute(routes: readonly string[]): string | undefined {
  const unique = [...new Set(routes)];
  if (unique.length === 1) return unique[0];
  if (!unique.length) return undefined;
  const paths = unique.map(route => route.split("?")[0].split("/").filter(Boolean));
  const common: string[] = [];
  for (let index = 0; paths.every(segments => index < segments.length - 1 && segments[index] === paths[0][index]); index++)
    common.push(paths[0][index]);
  if (common.at(-1) === "quizzes") common.pop();
  // Anything shallower than a content root (/v2/topics/<root>) is not a useful result.
  return common.length >= 3 ? `/${common.join("/")}` : undefined;
}

/** The page that shows what a job of this kind produced or touched, when the job did not record a better one. */
function defaultResultRoute(job: RouteFields): string {
  const kind: BackgroundJobKind = job.kind;
  switch (kind) {
    case "ai-question":
      return job.aiOperation === "archive-v3-import" ? "/v2/topics/source-pdfs" : "/v2/topics/content-v3";
    case "ai-migrate": return "/v2/topics/content-v3";
    case "publish": return "/v2/topics";
    case "amc-import": return "/v2/import/pdf";
    case "source-pdf-sync": return "/v2/topics/source-pdfs";
    case "web-git": return "/v2/web";
    case "contest-schedule": return "/v2/topics/contests?tab=schedule";
    case "deploy":
      if (job.component === "mobile-ios") return "/v2/ios";
      if (job.component === "mobile-android") return "/v2/android";
      if (job.target === "production") return "/v2/environments/production";
      if (job.target === "staging") return "/v2/environments/development";
      return "/v2/web";
    default: {
      // A new job kind must say where its result is shown.
      const unhandled: never = kind;
      throw new Error(`Job kind ${String(unhandled)} has no View result route.`);
    }
  }
}

/**
 * Every job has a View result: the page of what it produced or touched (quiz, folder, topic, environment, …).
 * The job's own route wins unless it points back at the jobs pages; a job made of tasks with result pages
 * links to their shared page; otherwise the kind's default page.
 */
export function jobResultRoute(job: RouteFields): string {
  const site = sourceSiteRoute(job);
  if (site && (!job.route || isJobsRoute(job.route) || job.route.split("?")[0] === "/v2/topics/source-sites")) return site;
  if (job.route && !isJobsRoute(job.route)) return job.route;
  const taskRoutes = (job.report?.steps ?? []).flatMap(step => step.resultRoute ? [step.resultRoute] : []);
  return commonTaskRoute(taskRoutes) ?? defaultResultRoute(job);
}

export function withJobResultRoute<T extends RouteFields>(job: T): T & { route: string } {
  return { ...job, route: jobResultRoute(job) };
}
