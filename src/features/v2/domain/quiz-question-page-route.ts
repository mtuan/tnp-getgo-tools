/**
 * The per-question pages of a V3 quiz (`…/quizzes/<quiz>/q10`, `…/q10/static`, `…/q10/dynamic`) are deprecated.
 * A question is shown on its quiz page instead: `…/quizzes/<quiz>?tab=static|dynamic&question=q10`.
 * Returns that quiz page for a per-question route, or null when the route is not one.
 */
export function quizQuestionPageRoute(route: string, tab?: "static" | "dynamic"): string | null {
  let url: URL;
  try {
    url = new URL(route, "app://getgo");
  } catch {
    return null;
  }
  // A plain `<quiz>/<id>` is only a question when the id is a question file's id (q10, q3-duplicate-2,
  // ctx-<name> for a context) or a question number, so a folder's quiz route is never caught.
  const match = /^(\/v2\/topics\/content-v3\/.+\/quizzes\/[^/]+)\/([^/]+)\/(static|dynamic)\/?$/.exec(url.pathname)
    ?? /^(\/v2\/topics\/content-v3\/.+\/quizzes\/[^/]+)\/(q\d+(?:-duplicate-\d+)?|ctx-[^/]+|\d+(?:\.\d+)?)\/?$/i.exec(url.pathname);
  if (!match) return null;
  const [, quizRoute, questionId, stage] = match;
  const id = decodeURIComponent(questionId);
  const params = new URLSearchParams(url.search);
  params.delete("tab");
  params.delete("question");
  const query = new URLSearchParams({
    tab: tab ?? (stage === "dynamic" ? "dynamic" : "static"),
    // The question file's id: the quiz page finds the question (or context) it names.
    question: id,
  });
  for (const [key, value] of params) query.append(key, value);
  return `${quizRoute}?${query.toString()}`;
}
