import type { FirebaseEnvironmentClient } from "../../authentication/main/firebase-environment-client.js";
import { contentV3Paths } from "../domain/content-v3-deploy.js";

type FirestoreValue =
  | { nullValue: null } | { booleanValue: boolean } | { integerValue: string } | { doubleValue: number }
  | { stringValue: string } | { timestampValue: string }
  | { arrayValue: { values: FirestoreValue[] } } | { mapValue: { fields: Record<string, FirestoreValue> } };

export function firestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === "object") return { mapValue: { fields: firestoreFields(value as Record<string, unknown>) } };
  return { stringValue: String(value) };
}

export function firestoreFields(record: Record<string, unknown>): Record<string, FirestoreValue> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined).map(([key, value]) => [key, firestoreValue(value)]));
}

export type CatalogCollection = "folders" | "quizzes";
export type CatalogWrite =
  | { collection: CatalogCollection; id: string; document: Record<string, unknown>; deployHash: string; hidden?: boolean }
  | { collection: CatalogCollection; id: string; remove: true }
  /** Sets only the number of quizzes of a folder that exists. */
  | { collection: "folders"; id: string; quizCount: number }
  /** Sets only the `hidden` field of a document that exists. */
  | { collection: CatalogCollection; id: string; setHidden: boolean };

async function failure(response: Response, action: string) {
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
  return new Error(`${action} failed (HTTP ${response.status}): ${payload.error?.message ?? response.statusText}`);
}

/** The deploy hash of every document in a V3 catalog collection. Reads only that one field (one read per document). */
export async function readCatalogHashes(client: FirebaseEnvironmentClient, collection: CatalogCollection): Promise<Map<string, string>> {
  const hashes = new Map<string, string>();
  let pageToken = "";
  do {
    const query = new URLSearchParams({ "mask.fieldPaths": "deployHash", pageSize: "300" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await client.firestore(`/${contentV3Paths[collection]}?${query}`);
    if (!response.ok) throw await failure(response, `Reading ${collection}`);
    const page = await response.json() as { documents?: Array<{ name: string; fields?: { deployHash?: { stringValue?: string } } }>; nextPageToken?: string };
    for (const document of page.documents ?? [])
      hashes.set(decodeURIComponent(document.name.split("/").at(-1) ?? ""), document.fields?.deployHash?.stringValue ?? "");
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return hashes;
}

/** Writes or removes catalog documents in one atomic commit (at most 500 writes). */
export async function commitCatalog(client: FirebaseEnvironmentClient, writes: CatalogWrite[]) {
  if (!writes.length) return;
  if (writes.length > 500) throw new Error("A catalog commit can hold at most 500 writes.");
  const { projectId } = await client.target();
  const base = `projects/${projectId}/databases/(default)/documents`;
  const deployedAt = new Date().toISOString();
  const body = {
    writes: writes.map((write) => {
      const name = `${base}/${contentV3Paths[write.collection]}/${write.id}`;
      if ("remove" in write) return { delete: name };
      if ("quizCount" in write) return { update: { name, fields: { quizCount: { integerValue: String(write.quizCount) } } }, updateMask: { fieldPaths: ["quizCount"] }, currentDocument: { exists: true } };
      if ("setHidden" in write) return { update: { name, fields: { hidden: { booleanValue: write.setHidden } } }, updateMask: { fieldPaths: ["hidden"] }, currentDocument: { exists: true } };
      // `hidden` is per environment, so it is not part of the document's deploy hash.
      return { update: { name, fields: { ...firestoreFields(write.document), hidden: { booleanValue: write.hidden === true }, deployHash: { stringValue: write.deployHash }, deployedAt: { timestampValue: deployedAt } } } };
    }),
  };
  const response = await client.firestore(":commit", { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) throw await failure(response, "Writing the V3 catalog");
}

/** The quizzes students can see directly in a folder, counted by Firestore. */
async function countVisibleQuizzes(client: FirebaseEnvironmentClient, folderId: string): Promise<number> {
  const equals = (fieldPath: string, value: FirestoreValue) => ({ fieldFilter: { field: { fieldPath }, op: "EQUAL", value } });
  const response = await client.firestore("/getgo-content-v3/catalog:runAggregationQuery", { method: "POST", body: JSON.stringify({
    structuredAggregationQuery: {
      structuredQuery: {
        from: [{ collectionId: "quizzes" }],
        where: { compositeFilter: { op: "AND", filters: [equals("folderId", { stringValue: folderId }), equals("hidden", { booleanValue: false })] } },
      },
      aggregations: [{ alias: "count", count: {} }],
    },
  }) });
  if (!response.ok) throw await failure(response, `Counting the quizzes of ${folderId}`);
  const answers = await response.json() as Array<{ result?: { aggregateFields?: { count?: { integerValue?: string } } } }>;
  const count = Number(answers.find((answer) => answer.result)?.result?.aggregateFields?.count?.integerValue ?? Number.NaN);
  if (!Number.isInteger(count)) throw new Error(`Counting the quizzes of ${folderId} gave no number.`);
  return count;
}

/**
 * Saves in every folder how many quizzes students can see in it (`quizCount`), so the app gets the counts with the
 * folders. Counted in Firebase after the quizzes are written, so it is right whatever was synced, moved or hidden, and
 * from which computer. It is not part of the deploy hash. Returns how many folders got a new count.
 */
export async function updateQuizCounts(client: FirebaseEnvironmentClient): Promise<number> {
  const saved = new Map<string, number | undefined>();
  let pageToken = "";
  do {
    const query = new URLSearchParams({ "mask.fieldPaths": "quizCount", pageSize: "300" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await client.firestore(`/${contentV3Paths.folders}?${query}`);
    if (!response.ok) throw await failure(response, "Reading folders");
    const page = await response.json() as { documents?: Array<{ name: string; fields?: { quizCount?: { integerValue?: string } } }>; nextPageToken?: string };
    for (const document of page.documents ?? []) {
      const count = document.fields?.quizCount?.integerValue;
      saved.set(decodeURIComponent(document.name.split("/").at(-1) ?? ""), count === undefined ? undefined : Number(count));
    }
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  const ids = [...saved.keys()];
  const changed: CatalogWrite[] = [];
  for (let start = 0; start < ids.length; start += 20) {
    await Promise.all(ids.slice(start, start + 20).map(async (id) => {
      const quizCount = await countVisibleQuizzes(client, id);
      if (quizCount !== saved.get(id)) changed.push({ collection: "folders", id, quizCount });
    }));
  }
  for (let start = 0; start < changed.length; start += 500) await commitCatalog(client, changed.slice(start, start + 500));
  return changed.length;
}
