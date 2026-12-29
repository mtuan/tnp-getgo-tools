/**
 * The player payload of a V3 quiz: what the app needs to show and grade questions, without authoring data.
 * A saved question can be 500 KB, almost all of it source extraction, review history and AI transcripts;
 * the player needs a few KB.
 */

/** Question fields the player uses. Everything else (sourceContent, reviews, AI history, feedback) stays local. */
const playerQuestionFields = ["schemaVersion", "id", "order", "status", "type", "category", "marks", "text", "assets", "answer", "explanation", "sharedContexts"] as const;

/** Of a dynamic question, the player runs the compiled module only; the TypeScript sources are authoring data. */
const playerDynamicFields = ["compiledJs", "quizBuilderApiVersion"] as const;

type JsonRecord = Record<string, unknown>;

export function playerQuestion(question: JsonRecord): JsonRecord {
  const result: JsonRecord = {};
  for (const field of playerQuestionFields) if (question[field] !== undefined) result[field] = question[field];
  const dynamic = question.dynamic;
  if (dynamic && typeof dynamic === "object" && typeof (dynamic as JsonRecord).compiledJs === "string") {
    const kept: JsonRecord = {};
    for (const field of playerDynamicFields) if ((dynamic as JsonRecord)[field] !== undefined) kept[field] = (dynamic as JsonRecord)[field];
    result.dynamic = kept;
  }
  return result;
}

/** Asset file names a value refers to as `asset:<file>` (in assets lists, text, answers or dynamic code). */
export function assetReferences(value: unknown): string[] {
  const names = new Set<string>();
  for (const match of JSON.stringify(value).matchAll(/asset:([A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9]+)/g)) names.add(match[1]);
  return [...names].sort();
}

/** Orders questions as the quiz shows them: by `order`, then by the number in the file name (q2 before q10). */
export function compareQuestionFiles(left: { order: number; file: string }, right: { order: number; file: string }) {
  return left.order - right.order || left.file.localeCompare(right.file, "en", { numeric: true });
}

/**
 * A separate Storage file, or (for small images) the image itself as a data URI inside the quiz JSON. `webpPath` is a
 * smaller copy of the same picture, or `webpDataUri` that copy itself when it is small; apps that do not know them, or
 * cannot show them, use `path`.
 */
export type PlayerAsset = { path: string; contentType: string; bytes: number; webpPath?: string; webpDataUri?: string } | { dataUri: string; contentType: string; bytes: number };

/** The Storage file name of an asset: its own name plus a short content hash, e.g. `fig-a6288934.png`. */
export function hashedAssetName(name: string, sha256: string) {
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
  const stem = name.slice(0, name.length - extension.length);
  return `${stem}-${sha256.slice(0, 8)}${extension.toLowerCase()}`;
}

/** The Storage file name of an asset's WebP copy, from the hash of its original, e.g. `fig-a6288934-w1.webp`. */
export function webpAssetName(name: string, sha256: string, recipe: string) {
  return `${hashedAssetName(name, sha256).replace(/\.[^.]*$/, "")}-${recipe}.webp`;
}

export interface QuizPlayerContent {
  schemaVersion: 1;
  quizId: string;
  questions: JsonRecord[];
  /** The quiz's shared TypeScript helpers, compiled with each dynamic question's module; absent when it has none. */
  sharedCode?: string;
  /** Asset file name (as questions refer to it) → its content-addressed Storage object. */
  assets: Record<string, PlayerAsset>;
}

const contentTypes: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".svg": "image/svg+xml", ".json": "application/json",
};

export function assetContentType(extension: string) {
  return contentTypes[extension.toLowerCase()] ?? "application/octet-stream";
}
