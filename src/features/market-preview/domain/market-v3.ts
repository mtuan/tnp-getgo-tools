import { isMarketAccess, marketAccess, type MarketAccess } from "./market-catalog.js";

/*
 * How the app chooses between Content V3 and the older catalog: a contest V3 has comes whole from V3, any other whole
 * from the older one. Mirrors GetGo Web's src/platform/getgo/content-v3-catalog.ts; change both together.
 */

type JsonRecord = Record<string, unknown>;
export type MarketDocument = { id: string; value: JsonRecord };
/** What V3 has on an environment: its folders and quiz entries, without their questions. */
export interface MarketV3 { folders: Map<string, JsonRecord>; quizzes: Map<string, JsonRecord> }

const record = (value: unknown): JsonRecord | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : undefined;

/**
 * The price set on a V3 topic or quiz itself (marketplace.pricing.type). Undefined when there is none: a quiz then
 * follows its topic, and a topic is free. A price that cannot be read locks, never opens.
 */
export function v3OwnAccess(value: unknown): MarketAccess | undefined {
  const pricing = record(record(record(value)?.fields)?.marketplace)?.pricing;
  if (!record(pricing)) return undefined;
  const type = record(pricing)?.type;
  return isMarketAccess(type) ? type : "subscription";
}

/** The contest of a V3 folder that holds quizzes; undefined for the folders above it and for hidden ones. */
function topicContest(folders: MarketV3["folders"], topicId: string): string | undefined {
  const contest = record(folders.get(topicId)?.fields)?.contestId;
  if (typeof contest !== "string" || !contest.trim()) return undefined;
  const seen = new Set<string>();
  for (let id: unknown = topicId; typeof id === "string" && !seen.has(id); id = folders.get(id)?.parentId) {
    if (folders.get(id)?.hidden === true) return undefined;
    seen.add(id);
  }
  return contest.trim().toLowerCase();
}

const shown = (entry: JsonRecord | undefined): entry is JsonRecord =>
  Boolean(entry) && entry!.hidden !== true && typeof entry!.contentPath === "string" && Number(entry!.questionCount) > 0;

/** Whether the app plays this quiz from its V3 file. */
export const playsFromV3 = (v3: MarketV3, quizId: string) => shown(v3.quizzes.get(quizId));

/** The quizzes V3 shows in a topic; none when V3 does not show the topic. */
export function v3TopicQuizzes(v3: MarketV3, topicId: string): MarketDocument[] {
  if (!topicContest(v3.folders, topicId)) return [];
  return [...v3.quizzes].flatMap(([id, value]) => shown(value) && value.folderId === topicId ? [{ id, value }] : []);
}

export interface V3MarketTopic { id: string; contestId: string; folder: JsonRecord; access: MarketAccess; quizCount: number }

/**
 * The topics students get from V3, at the price set in V3. A paid topic is left out unless the
 * marketplace has its price, because families could not buy it.
 */
export function v3MarketTopics(v3: MarketV3, listings: ReadonlyMap<string, JsonRecord>): V3MarketTopic[] {
  return [...v3.folders].flatMap(([id, folder]): V3MarketTopic[] => {
    const contestId = topicContest(v3.folders, id);
    const quizCount = v3TopicQuizzes(v3, id).length;
    const access = v3OwnAccess(folder) ?? "free";
    if (!contestId || !quizCount || (access === "paid" && marketAccess(listings.get(id)) !== "paid")) return [];
    return [{ id, contestId, folder, access, quizCount }];
  }).sort((a, b) => Number(record(a.folder.fields)?.order ?? Infinity) - Number(record(b.folder.fields)?.order ?? Infinity) || a.id.localeCompare(b.id));
}
