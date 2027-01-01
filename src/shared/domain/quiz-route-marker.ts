/**
 * Where a quiz starts in the segments of a route: the index of the last "quizzes" that has something after it, or -1. A
 * group of quizzes is a topic inside the "quizzes" folder of another one, so its quizzes have two:
 * `<topic>/quizzes/<group>/quizzes/<quiz>`.
 */
export function quizMarkerIndex(segments: readonly string[]): number {
  return segments.slice(0, -1).lastIndexOf("quizzes");
}
