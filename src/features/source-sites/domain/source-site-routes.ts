export const sourceSitesRoute = "/v2/topics/source-sites";

/** The file shown in a site's preview panel: `?file=<key>`, with `#<from>-<to>` for one quiz of a PDF. */
export function sourceSiteFileFromRoute(route: string): string | null {
  return new URL(route, "app://getgo").searchParams.get("file") || null;
}

/** A site's route, with the file its panel shows. */
export function sourceSiteRoute(siteId: string, fileKey?: string | null): string {
  const route = `${sourceSitesRoute}/${encodeURIComponent(siteId)}`;
  return fileKey ? `${route}?${new URLSearchParams({ file: fileKey })}` : route;
}
