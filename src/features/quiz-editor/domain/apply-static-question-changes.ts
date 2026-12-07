import type { ContestQuizQuestionRecord, DynamicStaticQuestionChange } from "../../../shared/domain/models.js";

const protectedRoots = new Set([
  "advancedDynamic", "aiResponse", "aiFixHistory", "authoringMode",
]);

function pointerSegments(path: string): string[] {
  if (!path.startsWith("/") || path === "/")
    throw new Error(`Invalid static question change path: ${path}`);
  const segments = path.slice(1).split("/").map(segment =>
    segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (segments.some(segment => !segment || segment === "__proto__" || segment === "prototype" || segment === "constructor"))
    throw new Error(`Unsafe static question change path: ${path}`);
  if (protectedRoots.has(segments[0]!))
    throw new Error(`Dynamic editor metadata cannot be changed through a static question patch: ${path}`);
  return segments;
}

export function applyStaticQuestionChanges(
  question: ContestQuizQuestionRecord,
  changes: DynamicStaticQuestionChange[] | undefined,
): ContestQuizQuestionRecord {
  if (!changes?.length) return question;
  const next = structuredClone(question) as Record<string, unknown>;
  for (const change of changes) {
    if (change.operation === "set" && !Object.hasOwn(change, "value"))
      throw new Error(`Static question set operation is missing a value: ${change.path}`);
    const segments = pointerSegments(change.path);
    let parent: Record<string, unknown> | unknown[] = next;
    for (const segment of segments.slice(0, -1)) {
      const value = Array.isArray(parent) ? parent[Number(segment)] : parent[segment];
      if (!value || typeof value !== "object")
        throw new Error(`Static question change path does not exist: ${change.path}`);
      parent = value as Record<string, unknown> | unknown[];
    }
    const key = segments.at(-1)!;
    if (Array.isArray(parent)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= parent.length)
        throw new Error(`Static question array index is invalid: ${change.path}`);
      if (change.operation === "remove") parent.splice(index, 1);
      else parent[index] = structuredClone(change.value);
    } else if (change.operation === "remove") {
      if (!Object.hasOwn(parent, key)) throw new Error(`Static question change path does not exist: ${change.path}`);
      delete parent[key];
    } else {
      parent[key] = structuredClone(change.value);
    }
  }
  return next as unknown as ContestQuizQuestionRecord;
}

function conclusionChoiceReferences(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const references = value.matchAll(
    /\b(?:choice|option|shown in|answer is|hình|phương án|đáp án(?: đúng)? là)\s+([A-Z])\b/gi,
  );
  return [...references].map(match => match[1]!.toUpperCase());
}

export function validateStaticQuestionChanges(
  question: ContestQuizQuestionRecord,
  changes: DynamicStaticQuestionChange[] | undefined,
) {
  if (!changes?.length) return;
  const next = applyStaticQuestionChanges(question, changes);
  const previousAnswer = question.answer as { correct?: unknown } | undefined;
  const nextAnswer = next.answer as { correct?: unknown } | undefined;
  const previousCorrect = previousAnswer?.correct;
  const nextCorrect = nextAnswer?.correct;
  if (previousCorrect === nextCorrect) return;
  for (const locale of ["en", "vi"] as const) {
    const explanation = question.explanation as { en?: unknown; vi?: unknown } | undefined;
    const previousExplanation = explanation?.[locale];
    const supported = typeof previousExplanation === "string"
      || typeof question[locale === "en" ? "text_en" : "text_vn"] === "string";
    if (!supported) continue;
    const path = `/explanation/${locale}`;
    const patch = changes.find(change => change.path === path && change.operation === "set");
    if (!patch || typeof patch.value !== "string" || !patch.value.trim())
      throw new Error(`Changing the static correct answer requires a non-empty ${path} patch.`);
    const oldReferences = conclusionChoiceReferences(previousExplanation);
    if (typeof previousCorrect === "string" && oldReferences.includes(previousCorrect.toUpperCase())
      && typeof nextCorrect === "string"
      && !conclusionChoiceReferences(patch.value).includes(nextCorrect.toUpperCase()))
      throw new Error(`${path} must update its conclusion to the new correct choice ${nextCorrect}.`);
  }
}
