/**
 * The per-question pages of a V3 quiz (`…/quizzes/<quiz>/q10`, `…/q10/static`, `…/q10/dynamic`) are deprecated.
 * A question is shown on its quiz page instead: `…/quizzes/<quiz>?tab=static|dynamic&question=10`.
 * Returns that quiz page for a per-question route, or null when the route is not one.
 */
export function quizQuestionPageRoute(route: string, tab?: "static" | "dynamic"): string | null {
  let url: URL;
  try {
    url = new URL(route, "app://getgo");
  } catch {
    return null;
  }
  // A plain `<quiz>/<id>` is only a question when the id looks like one, so a folder's quiz route is never caught.
  const match = /^(\/v2\/topics\/content-v3\/.+\/quizzes\/[^/]+)\/([^/]+)\/(static|dynamic)\/?$/.exec(url.pathname)
    ?? /^(\/v2\/topics\/content-v3\/.+\/quizzes\/[^/]+)\/(q\d+)\/?$/i.exec(url.pathname);
  if (!match) return null;
  const [, quizRoute, questionId, stage] = match;
  const id = decodeURIComponent(questionId);
  const params = new URLSearchParams(url.search);
  params.delete("tab");
  params.delete("question");
  const query = new URLSearchParams({
    tab: tab ?? (stage === "dynamic" ? "dynamic" : "static"),
    question: /^q\d+$/i.test(id) ? String(Number(id.slice(1))) : id,
  });
  for (const [key, value] of params) query.append(key, value);
  return `${quizRoute}?${query.toString()}`;
}
