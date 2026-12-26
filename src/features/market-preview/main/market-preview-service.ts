import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import { decodeFirestoreValue } from "../../payment-orders/main/billing-order-read-service.js";
import type { EnvironmentTarget } from "../../../shared/domain/environments.js";
import { isMarketVisible, marketAccess, marketQuizAccess, marketText, type MarketAccess, type MarketCatalog, type MarketQuiz, type MarketText, type MarketTopic } from "../domain/market-catalog.js";

type JsonRecord = Record<string, unknown>;
type FirestoreDocument = { name: string; fields?: Record<string, Parameters<typeof decodeFirestoreValue>[0]> };
/** The one call this feature makes to Firebase: a read. */
export type FirestoreReader = (relativePath: string) => Promise<Response>;

const listingFields = ["topicId", "title", "state", "listed", "featured", "experimental", "access", "pricing", "publishedAt"];
const topicFields = ["id", "contestId", "type", "title", "rounds", "gradeGroups", "grades", "quizIds", "publishedAt"];
const quizFields = ["title", "year", "access", "marketplace"];

/** Every document of a collection, reading only the listed fields. */
async function readAll(read: FirestoreReader, collection: string, fields: string[]): Promise<Array<{ id: string; value: JsonRecord }>> {
  const documents: Array<{ id: string; value: JsonRecord }> = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "300", ...(pageToken ? { pageToken } : {}) });
    for (const field of fields) query.append("mask.fieldPaths", field);
    const response = await read(`${collection}?${query}`);
    if (!response.ok) throw new Error(`Reading ${collection} failed (HTTP ${response.status}).`);
    const page = await response.json() as { documents?: FirestoreDocument[]; nextPageToken?: string };
    for (const document of page.documents ?? []) documents.push({
      id: decodeURIComponent(document.name.split("/").at(-1) ?? ""),
      value: Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeFirestoreValue(value)])),
    });
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return documents;
}

const list = (value: unknown): JsonRecord[] => Array.isArray(value) ? value.filter((item) => item && typeof item === "object") as JsonRecord[] : [];
const numbers = (value: unknown): number[] => Array.isArray(value) ? value.map(Number).filter(Number.isFinite) : [];
const text = (value: unknown): MarketText => value && typeof value === "object" ? value as MarketText : typeof value === "string" ? value : "";

/** A topic from its own fields and its marketplace info. */
export function marketTopic(id: string, topic: JsonRecord, listing: JsonRecord, quizCount: number): MarketTopic {
  const groups = list(topic.gradeGroups);
  const publishedAt = [listing.publishedAt, topic.publishedAt].filter((value): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
  return {
    id, contestId: typeof topic.contestId === "string" ? topic.contestId : null, contentType: String(topic.type ?? ""),
    title: text(topic.title), access: marketAccess(listing), quizCount,
    rounds: list(topic.rounds).map((round) => ({ id: String(round.id ?? ""), title: text(round.title) })),
    gradeGroups: groups.length ? groups.map((group) => ({ title: text(group.title), grades: numbers(group.grades) }))
      : numbers(topic.grades).map((grade) => ({ title: String(grade), grades: [grade] })),
    publishedAt,
  };
}

/** A quiz's card, with the access of its topic unless it sets its own. */
export const marketQuiz = (id: string, value: JsonRecord, topicAccess: MarketAccess): MarketQuiz =>
  ({ id, title: text(value.title) || id, year: typeof value.year === "string" || typeof value.year === "number" ? String(value.year) : "", access: marketQuizAccess(value, topicAccess) });

/** By title: the app's order for a student who has not started any quiz. */
export const byQuizTitle = (a: MarketQuiz, b: MarketQuiz) => marketText(a.title, "vi").localeCompare(marketText(b.title, "vi"));

/** The public listings that have published content, joined and ordered as the app does. */
export async function readMarketTopics(read: FirestoreReader): Promise<MarketTopic[]> {
  const [listings, topics] = await Promise.all([
    readAll(read, "/getgo-marketplace-topics", listingFields),
    readAll(read, "/getgo-content-v2/catalog/topics", topicFields),
  ]);
  const byId = new Map(topics.map(({ id, value }) => [typeof value.id === "string" ? value.id : id, value]));
  const featured = (value: JsonRecord) => Number(value.state === "featured" || (value.state === undefined && value.featured === true));
  return listings.filter(({ value }) => isMarketVisible(value) && value.experimental !== true)
    .sort((a, b) => featured(b.value) - featured(a.value) || String(a.value.title ?? "").localeCompare(String(b.value.title ?? "")))
    .flatMap(({ id: documentId, value: listing }): MarketTopic[] => {
      const id = typeof listing.topicId === "string" ? listing.topicId : documentId;
      const topic = byId.get(id);
      if (!topic) return [];
      return [marketTopic(id, topic, listing, Array.isArray(topic.quizIds) ? topic.quizIds.length : 0)];
    });
}

/** A topic's visible quizzes by title. */
export async function readMarketQuizzes(read: FirestoreReader, topicId: string, topicAccess: MarketAccess): Promise<MarketQuiz[]> {
  const quizzes = await readAll(read, `/getgo-marketplace-topics/${encodeURIComponent(topicId)}/quizzes`, quizFields);
  return quizzes.filter(({ value }) => isMarketVisible(value.marketplace))
    .map(({ id, value }) => marketQuiz(id, value, topicAccess)).sort(byQuizTitle);
}

/** What students find on an environment, read live from its own Firebase project. It only reads. */
export class MarketPreviewService {
  constructor(private readonly auth: FirebaseAuthService) {}

  private reader(target: EnvironmentTarget) {
    const client = new FirebaseEnvironmentClient(this.auth, target);
    return { client, read: (relativePath: string) => client.firestore(relativePath) };
  }

  async catalog(target: EnvironmentTarget): Promise<MarketCatalog> {
    const { client, read } = this.reader(target);
    const [{ projectId }, topics] = await Promise.all([client.target(), readMarketTopics(read)]);
    return { projectId, topics };
  }

  quizzes(target: EnvironmentTarget, topicId: string, topicAccess: MarketAccess): Promise<MarketQuiz[]> {
    return readMarketQuizzes(this.reader(target).read, topicId, topicAccess);
  }
}
