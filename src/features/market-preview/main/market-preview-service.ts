import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import { decodeFirestoreValue } from "../../payment-orders/main/billing-order-read-service.js";
import type { EnvironmentTarget } from "../../../shared/domain/environments.js";
import { isMarketVisible, marketAccess, marketContestId, marketQuizAccess, marketText, type MarketAccess, type MarketCatalog, type MarketQuiz, type MarketText, type MarketTopic } from "../domain/market-catalog.js";
import { playsFromV3, v3MarketTopics, v3OwnAccess, v3TopicQuizzes, type MarketV3 } from "../domain/market-v3.js";
import { fetchWithRetry } from "../../authentication/main/firebase-auth-http.js";

type JsonRecord = Record<string, unknown>;
type FirestoreDocument = { name: string; fields?: Record<string, Parameters<typeof decodeFirestoreValue>[0]> };
/** The one call this feature makes to Firebase: a read. */
export type FirestoreReader = (relativePath: string) => Promise<Response>;

const listingFields = ["topicId", "title", "state", "listed", "featured", "experimental", "access", "pricing", "publishedAt"];
const topicFields = ["id", "contestId", "type", "title", "rounds", "gradeGroups", "grades", "quizIds", "publishedAt"];
const quizFields = ["title", "year", "access", "marketplace"];
const v3FolderFields = ["fields", "parentId", "hidden", "deployedAt"];
const v3QuizFields = ["folderId", "hidden", "contentPath", "questionCount", "deployedAt", "fields.marketplace", "fields.title", "fields.year"];
const noV3: MarketV3 = { folders: new Map(), quizzes: new Map() };

class ReadFailure extends Error {
  constructor(collection: string, readonly status: number) { super(`Reading ${collection} failed (HTTP ${status}).`); }
}

/** Every document of a collection, reading only the listed fields. */
async function readAll(read: FirestoreReader, collection: string, fields: string[]): Promise<Array<{ id: string; value: JsonRecord }>> {
  const documents: Array<{ id: string; value: JsonRecord }> = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "300", ...(pageToken ? { pageToken } : {}) });
    for (const field of fields) query.append("mask.fieldPaths", field);
    const response = await read(`${collection}?${query}`);
    if (!response.ok) throw new ReadFailure(collection, response.status);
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

/** The V3 catalog. An environment that refuses the read has no V3 for students, so the older catalog shows there. */
export async function readMarketV3(read: FirestoreReader): Promise<MarketV3> {
  try {
    const [folders, quizzes] = await Promise.all([
      readAll(read, "/getgo-content-v3/catalog/folders", v3FolderFields),
      readAll(read, "/getgo-content-v3/catalog/quizzes", v3QuizFields),
    ]);
    return { folders: new Map(folders.map(({ id, value }) => [id, value])), quizzes: new Map(quizzes.map(({ id, value }) => [id, value])) };
  } catch (cause) {
    if (cause instanceof ReadFailure && cause.status === 403) return noV3;
    throw cause;
  }
}

/** The public topics as the app lists them: a contest V3 has comes from V3 alone, any other from the older catalog. */
export async function readMarketTopics(read: FirestoreReader, v3: MarketV3 = noV3): Promise<MarketTopic[]> {
  const [listings, topics] = await Promise.all([
    readAll(read, "/getgo-marketplace-topics", listingFields),
    readAll(read, "/getgo-content-v2/catalog/topics", topicFields),
  ]);
  const byId = new Map(topics.map(({ id, value }) => [typeof value.id === "string" ? value.id : id, value]));
  const featured = (value: JsonRecord) => Number(value.state === "featured" || (value.state === undefined && value.featured === true));
  const fromV3 = v3MarketTopics(v3, new Map(listings.map(({ id, value }) => [id, value])));
  const v3Contests = new Set(fromV3.map((topic) => topic.contestId));
  const v3Topics = fromV3.map(({ id, contestId, folder, access, quizCount }): MarketTopic => ({
    ...marketTopic(id, { ...(folder.fields as JsonRecord), publishedAt: folder.deployedAt }, {}, quizCount), contestId, access,
  }));
  const older = listings.filter(({ value }) => isMarketVisible(value) && value.experimental !== true)
    .sort((a, b) => featured(b.value) - featured(a.value) || String(a.value.title ?? "").localeCompare(String(b.value.title ?? "")))
    .flatMap(({ id: documentId, value: listing }): MarketTopic[] => {
      const id = typeof listing.topicId === "string" ? listing.topicId : documentId;
      const topic = byId.get(id);
      if (!topic) return [];
      return [marketTopic(id, topic, listing, Array.isArray(topic.quizIds) ? topic.quizIds.length : 0)];
    });
  return [...v3Topics, ...older.filter((topic) => !v3Contests.has(marketContestId(topic)))];
}

/** A topic's visible quizzes by title. */
export async function readMarketQuizzes(read: FirestoreReader, topicId: string, topicAccess: MarketAccess, v3: MarketV3 = noV3): Promise<MarketQuiz[]> {
  const quizzes = await readAll(read, `/getgo-marketplace-topics/${encodeURIComponent(topicId)}/quizzes`, quizFields);
  const fromV3 = v3TopicQuizzes(v3, topicId);
  if (fromV3.length) {
    // The older record only adds what V3 does not have; it no longer decides who can open the quiz.
    const older = new Map(quizzes.map(({ id, value }) => [id, value]));
    return fromV3.map(({ id, value }) => ({ ...marketQuiz(id, { ...older.get(id), ...(value.fields as JsonRecord) }, topicAccess), access: v3OwnAccess(value) ?? topicAccess })).sort(byQuizTitle);
  }
  return quizzes.filter(({ value }) => isMarketVisible(value.marketplace))
    .map(({ id, value }) => marketQuiz(id, value, topicAccess)).sort(byQuizTitle);
}

/** What students find on an environment, read live from its own Firebase project. It only reads. */
export class MarketPreviewService {
  /** The V3 catalog of each environment, read with its topics and used for their quizzes. */
  private readonly v3 = new Map<EnvironmentTarget, Promise<MarketV3>>();

  constructor(private readonly auth: FirebaseAuthService) {}

  private reader(target: EnvironmentTarget) {
    const client = new FirebaseEnvironmentClient(this.auth, target);
    return { client, read: (relativePath: string) => client.firestore(relativePath) };
  }

  /** Read without signing in, as students get it: a publisher may see V3 where students cannot. */
  private readV3(target: EnvironmentTarget, refresh = false): Promise<MarketV3> {
    const known = this.v3.get(target);
    if (known && !refresh) return known;
    const { client } = this.reader(target);
    const request = client.target().then(({ projectId }) => readMarketV3((relativePath) => fetchWithRetry(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents${relativePath}`,
      {}, `Firestore request ${relativePath}`, 30_000)));
    this.v3.set(target, request);
    request.catch(() => { if (this.v3.get(target) === request) this.v3.delete(target); });
    return request;
  }

  async catalog(target: EnvironmentTarget): Promise<MarketCatalog> {
    const { client, read } = this.reader(target);
    const [{ projectId }, topics] = await Promise.all([client.target(), this.readV3(target, true).then((v3) => readMarketTopics(read, v3))]);
    return { projectId, topics };
  }

  async quizzes(target: EnvironmentTarget, topicId: string, topicAccess: MarketAccess): Promise<MarketQuiz[]> {
    return readMarketQuizzes(this.reader(target).read, topicId, topicAccess, await this.readV3(target));
  }

  /** Whether the app plays this quiz from V3. */
  async playsFromV3(target: EnvironmentTarget, quizId: string): Promise<boolean> {
    return playsFromV3(await this.readV3(target), quizId);
  }
}
