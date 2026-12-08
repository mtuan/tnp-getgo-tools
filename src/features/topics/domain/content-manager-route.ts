export function topicIdFromManagerRoute(route: string): string | undefined {
  const pathname = new URL(route, "https://getgo.local").pathname;
  const relative = pathname
    .replace(/^\/topics\/?/, "")
    .replace(/^folders\/?/, "");
  return relative.split("/quizzes/")[0] || undefined;
}
