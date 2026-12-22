/** A route path with each segment decoded: "SEAMO/National%20Round" → "SEAMO/National Round", as the content's paths are. */
export function decodeRoutePath(path: string): string {
  return path.split("/").map(segment => { try { return decodeURIComponent(segment); } catch { return segment; } }).join("/");
}

export function topicIdFromManagerRoute(route: string): string | undefined {
  const pathname = new URL(route, "https://getgo.local").pathname;
  const relative = pathname
    .replace(/^\/topics\/?/, "")
    .replace(/^folders\/?/, "");
  return decodeRoutePath(relative.split("/quizzes/")[0]) || undefined;
}
