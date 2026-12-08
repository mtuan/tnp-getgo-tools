export type V2DynamicQuestionEditRoute = {
  dataset?: "v3";
  topicId: string;
  quizId: string;
  question: string;
};

export function v2DynamicQuestionEditRoute(
  route: string,
): V2DynamicQuestionEditRoute | null {
  const pathname = new URL(route, "app://getgo").pathname;
  const v3 = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([^/]+)\/([^/]+)\/dynamic\/?$/.exec(pathname);
  const match = v3 ?? /^\/v2\/topics\/content\/([^/]+)\/quizzes\/([^/]+)\/([^/]+)\/dynamic\/?$/.exec(pathname);
  if (!match) return null;
  return {
    ...(v3 ? { dataset: "v3" as const } : {}),
    topicId: decodeURIComponent(match[1].split("/").at(-1) ?? match[1]),
    quizId: decodeURIComponent(match[2]),
    question: decodeURIComponent(match[3]),
  };
}
