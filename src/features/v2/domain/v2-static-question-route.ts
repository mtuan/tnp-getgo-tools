export type V2StaticQuestionEditRoute = {
  topicId: string;
  quizId: string;
  question: string;
};

export function v2StaticQuestionEditRoute(route: string): V2StaticQuestionEditRoute | null {
  const pathname = new URL(route, "app://getgo").pathname;
  const match = /^\/v2\/topics\/content\/([^/]+)\/quizzes\/([^/]+)\/([^/]+)\/static\/?$/.exec(pathname);
  if (!match) return null;
  return {
    topicId: decodeURIComponent(match[1]),
    quizId: decodeURIComponent(match[2]),
    question: decodeURIComponent(match[3]),
  };
}
