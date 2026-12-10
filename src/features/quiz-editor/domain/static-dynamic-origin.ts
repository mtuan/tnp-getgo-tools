import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import {
  normalizedRenderedText,
  questionContentDifferences,
  valueDifferences,
  type QuestionContentDifference,
} from "./question-comparison.js";
import { withQuestionStatus } from "./question-status.js";

type ChoiceFormatter = (answer: object, value: unknown) => unknown;
type OriginQuestion = {
  [key: string]: unknown;
  category?: string;
  text_en: unknown;
  text_vn?: unknown;
  image_datas?: string[];
  explanation?: unknown;
  answer: {
    [key: string]: unknown;
    type: string;
    correct: string | number | string[];
    choices?: Record<string, unknown>;
    otherChoiceKey?: string;
  };
};

function normalizedAsset(value: unknown): string {
  return normalizedRenderedText(value).split(/[?#]/u, 1)[0] ?? "";
}

function comparableExplanation(value: unknown) {
  if (typeof value === "string")
    return { en: normalizedRenderedText(value), images: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return {
    ...(record.en === undefined ? {} : { en: normalizedRenderedText(record.en) }),
    ...(record.vi === undefined ? {} : { vi: normalizedRenderedText(record.vi) }),
    images: Array.isArray(record.images) ? record.images.map(normalizedAsset) : [],
  };
}

export function originStaticDifferences(
  dynamic: OriginQuestion,
  staticRecord: OriginQuestion,
  formatChoice: ChoiceFormatter,
): QuestionContentDifference[] {
  const content = questionContentDifferences(dynamic, staticRecord, formatChoice);
  const vietnamesePresence = (dynamic.text_vn === undefined) === (staticRecord.text_vn === undefined)
    ? []
    : valueDifferences(
        "text_vn",
        normalizedRenderedText(dynamic.text_vn),
        normalizedRenderedText(staticRecord.text_vn),
      );
  return [
    ...content,
    ...vietnamesePresence,
    ...valueDifferences(
      "category",
      normalizedRenderedText(dynamic.category),
      normalizedRenderedText(staticRecord.category),
    ),
    ...valueDifferences(
      "explanation",
      comparableExplanation(dynamic.explanation),
      comparableExplanation(staticRecord.explanation),
    ),
  ];
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const valueAt = (value: unknown, location: string[]) =>
  location.reduce<unknown>((current, key) => isPlainObject(current) ? current[key] : undefined, value);

/** Maps a difference path to the persisted question field that owns it. */
export function originFieldLocation(path: string): string[] {
  const [head, first, second] = path.split(".");
  if (head === "images") return ["image_datas"];
  if (head === "answer") {
    if (first === "choices" && second) return ["answer", "choices", second];
    return first && first !== "type" ? ["answer", first] : ["answer"];
  }
  if (head === "explanation") return first ? ["explanation", first] : ["explanation"];
  return [head];
}

/** Copies the field owning one difference path from `source` into a clone of `target`. */
export function copyOriginField<T extends object>(target: T, source: object, path: string): T {
  const next = structuredClone(target) as Record<string, unknown>;
  let location = originFieldLocation(path);
  for (let depth = 1; depth < location.length; depth += 1) {
    const parentPath = location.slice(0, depth);
    if (!isPlainObject(valueAt(next, parentPath)) || !isPlainObject(valueAt(source, parentPath))) {
      location = parentPath;
      break;
    }
  }
  const parent = (location.length > 1 ? valueAt(next, location.slice(0, -1)) : next) as Record<string, unknown>;
  const key = location[location.length - 1];
  const value = valueAt(source, location);
  if (value === undefined) delete parent[key];
  else parent[key] = structuredClone(value);
  return next as T;
}

/** Replaces only persisted static/rendered fields; dynamic generators remain unchanged. */
export function replaceManagerStaticFromOrigin(
  record: ContestQuizQuestionRecord,
  dynamic: OriginQuestion,
): ContestQuizQuestionRecord {
  const next = structuredClone(record);
  if (typeof dynamic.category === "string" && dynamic.category) next.category = dynamic.category;
  else delete next.category;
  next.text_en = structuredClone(dynamic.text_en ?? "");
  if (dynamic.text_vn === undefined) delete next.text_vn;
  else next.text_vn = structuredClone(dynamic.text_vn);
  next.image_datas = structuredClone(dynamic.image_datas ?? []);
  next.answer = structuredClone(dynamic.answer);
  if (dynamic.explanation === undefined) delete next.explanation;
  else next.explanation = structuredClone(dynamic.explanation);
  next.reviewStages = {
    static: false,
    dynamic: next.reviewStages?.dynamic ?? false,
  };
  return withQuestionStatus(next, "pending");
}
