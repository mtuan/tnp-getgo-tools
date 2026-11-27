export type V2DynamicQuestionEditRoute = {
  topicId: string;
  quizId: string;
  question: string;
};

export function v2DynamicQuestionEditRoute(
  route: string,
): V2DynamicQuestionEditRoute | null {
  const pathname = new URL(route, "app://getgo").pathname;
  const match = /^\/v2\/topics\/content\/([^/]+)\/quizzes\/([^/]+)\/dynamic-questions\/([^/]+)\/edit\/?$/.exec(pathname);
  if (!match) return null;
  return {
    topicId: decodeURIComponent(match[1]),
    quizId: decodeURIComponent(match[2]),
    question: decodeURIComponent(match[3]),
  };
}
