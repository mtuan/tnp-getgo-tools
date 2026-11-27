import type { AppSettings, ContentV2RouteData } from "../../../shared/domain/models.js";

const overviews = new Map<AppSettings["environment"], ContentV2RouteData>();
const topics = new Map<string, ContentV2RouteData>();

const topicKey = (environment: AppSettings["environment"], topicId: string) => `${environment}:${topicId}`;

export function cachedContentV2Overview(environment: AppSettings["environment"]): ContentV2RouteData | null {
  return overviews.get(environment) ?? null;
}

export function cachedContentV2Route(environment: AppSettings["environment"], topicId?: string): ContentV2RouteData | null {
  if (!topicId) return cachedContentV2Overview(environment);
  return topics.get(topicKey(environment, topicId))
    ?? [...overviews.values()].find((data) => data.content.topics.some((topic) => topic.id === topicId))
    ?? null;
}

export function cacheContentV2Route(environment: AppSettings["environment"], data: ContentV2RouteData, topicId?: string): void {
  if (topicId) topics.set(topicKey(environment, topicId), data);
  else overviews.set(environment, data);
}
