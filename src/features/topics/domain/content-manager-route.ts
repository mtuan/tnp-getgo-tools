import { quizMarkerIndex } from "../../../shared/domain/quiz-route-marker.js";

/** A route path with each segment decoded: "SEAMO/National%20Round" → "SEAMO/National Round", as the content's paths are. */
export function decodeRoutePath(path: string): string {
  return path.split("/").map(segment => { try { return decodeURIComponent(segment); } catch { return segment; } }).join("/");
}

const managerRouteSegments = (route: string) => new URL(route, "https://getgo.local").pathname
  .replace(/^\/topics\/?/, "")
  .replace(/^folders\/?/, "")
  .split("/").filter(Boolean);

export function topicIdFromManagerRoute(route: string): string | undefined {
  const segments = managerRouteSegments(route);
  const marker = quizMarkerIndex(segments);
  return decodeRoutePath((marker < 0 ? segments : segments.slice(0, marker)).join("/")) || undefined;
}

/** The path of the group a route may name, `<topic>/quizzes/<group>`. It looks like a quiz's route, so only the content tells. */
export function groupPathFromManagerRoute(route: string): string | undefined {
  const segments = managerRouteSegments(route);
  const marker = quizMarkerIndex(segments);
  return marker > 0 && marker === segments.length - 2 ? decodeRoutePath(segments.join("/")) : undefined;
}
