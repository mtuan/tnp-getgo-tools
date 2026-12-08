export type V2StaticQuestionEditRoute = {
  dataset?: "v3";
  topicId: string;
  quizId: string;
  question: string;
};

export function v2StaticQuestionEditRoute(route: string): V2StaticQuestionEditRoute | null {
  const pathname = new URL(route, "app://getgo").pathname;
  const v3 = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([^/]+)\/([^/]+)\/static\/?$/.exec(pathname);
  const match = v3 ?? /^\/v2\/topics\/content\/([^/]+)\/quizzes\/([^/]+)\/([^/]+)\/static\/?$/.exec(pathname);
  if (!match) return null;
  return {
    ...(v3 ? { dataset: "v3" as const } : {}),
    topicId: decodeURIComponent(match[1].split("/").at(-1) ?? match[1]),
    quizId: decodeURIComponent(match[2]),
    question: decodeURIComponent(match[3]),
  };
}
