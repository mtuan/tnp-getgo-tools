import type { WebDeploymentTarget } from "./models.js";

/**
 * The Firebase environments Tools deploys to, in sidebar order. Everything per environment comes from here: the
 * route, the sidebar label, the config folder under configs/deploys, and the short name jobs use. The Dev, Staging
 * and Prod pages are one page (V2EnvironmentPage) given a target, so adding an environment is one entry below.
 */
export const environments = [
  { target: "development", deployName: "getgo-dev", shortName: "Dev" },
  { target: "staging", deployName: "getgo-staging", shortName: "Staging" },
  { target: "production", deployName: "getgo", shortName: "Prod" },
] as const satisfies ReadonlyArray<{ target: WebDeploymentTarget; deployName: string; shortName: string }>;

export type EnvironmentTarget = (typeof environments)[number]["target"];

const byTarget = new Map<string, (typeof environments)[number]>(environments.map((item) => [item.target, item]));
const environment = (target: WebDeploymentTarget) => byTarget.get(target)!;

/** The environment's page, e.g. /v2/environments/staging. */
export const environmentRoute = (target: WebDeploymentTarget) => `/v2/environments/${target}`;
/** Its folder under configs/deploys (getgo-dev, getgo-staging, getgo). */
export const environmentDeployName = (target: WebDeploymentTarget) => environment(target).deployName;
/** Its short name in job titles and messages (Dev, Staging, Prod). */
export const environmentShortName = (target: WebDeploymentTarget) => environment(target).shortName;

export const isEnvironmentTarget = (value: unknown): value is EnvironmentTarget => typeof value === "string" && byTarget.has(value);

/** For IPC handlers: the target, or an error naming the environments there are. */
export function parseEnvironmentTarget(value: unknown): EnvironmentTarget {
  if (!isEnvironmentTarget(value)) throw new Error(`Choose ${environments.map((item) => item.shortName).join(", ")}.`);
  return value;
}

/** The environment page a path belongs to: its target and root route, or null. */
export function environmentOfPath(pathname: string): { target: EnvironmentTarget; root: string } | null {
  const target = pathname.match(/^\/v2\/environments\/([^/]+)(?:\/|$)/)?.[1];
  return isEnvironmentTarget(target) ? { target, root: environmentRoute(target) } : null;
}
