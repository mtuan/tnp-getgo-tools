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
  // "The answer is 30 (D)."
  const labelled = value.matchAll(/(?:answer is|đáp án(?: đúng)? là)[^\n]*\(([A-Z])\)/gi);
  return [...references, ...labelled].map(match => match[1]!.toUpperCase());
}

export function validateStaticQuestionChanges(
  question: ContestQuizQuestionRecord,
  changes: DynamicStaticQuestionChange[] | undefined,
) {
  if (!changes?.length) return;
  const next = applyStaticQuestionChanges(question, changes);
  const changesProblemContent = changes.some(change =>
    /^\/(?:text_en|text_vn|image_datas|answer)(?:\/|$)/.test(change.path));
  const changesWording = changes.some(change => /^\/(?:text_en|text_vn)(?:\/|$)/.test(change.path));
  const previousAnswer = question.answer as { correct?: unknown } | undefined;
  const nextAnswer = next.answer as { correct?: unknown; choices?: unknown } | undefined;
  if (changesProblemContent) {
    const completeAnswer = changes.find(change => change.path === "/answer" && change.operation === "set");
    if (!completeAnswer || !completeAnswer.value || typeof completeAnswer.value !== "object")
      throw new Error("Changing static question content requires a complete /answer set patch.");
    const previousChoices = previousAnswer && "choices" in previousAnswer
      ? (previousAnswer as { choices?: unknown }).choices : undefined;
    if (previousChoices && (!nextAnswer?.choices || typeof nextAnswer.choices !== "object"))
      throw new Error("The complete static /answer patch must preserve a valid choices object.");
    if (nextAnswer?.choices && typeof nextAnswer.correct === "string"
      && !Object.hasOwn(nextAnswer.choices as object, nextAnswer.correct))
      throw new Error("The complete static /answer patch must contain its correct choice.");
  }
  const previousCorrect = previousAnswer?.correct;
  const nextCorrect = nextAnswer?.correct;
  for (const locale of ["en", "vi"] as const) {
    const textPath = locale === "en" ? "/text_en" : "/text_vn";
    const previousText = question[locale === "en" ? "text_en" : "text_vn"];
    if (changesWording && typeof previousText === "string") {
      const textPatch = changes.find(change => change.path === textPath && change.operation === "set");
      if (!textPatch || typeof textPatch.value !== "string" || !textPatch.value.trim())
        throw new Error(`Changing static question wording requires a non-empty ${textPath} patch.`);
    }
    const explanation = question.explanation as { en?: unknown; vi?: unknown } | undefined;
    const previousExplanation = explanation?.[locale];
    const supported = typeof previousExplanation === "string"
      || typeof question[locale === "en" ? "text_en" : "text_vn"] === "string";
    if (!supported) continue;
    const path = `/explanation/${locale}`;
    const patch = changes.find(change => change.path === path && change.operation === "set");
    if (changesProblemContent && (!patch || typeof patch.value !== "string" || !patch.value.trim()))
      throw new Error(`Changing static question content requires a non-empty ${path} patch.`);
    if (previousCorrect === nextCorrect || !patch || typeof patch.value !== "string") continue;
    const oldReferences = conclusionChoiceReferences(previousExplanation);
    if (typeof previousCorrect === "string" && oldReferences.includes(previousCorrect.toUpperCase())
      && typeof nextCorrect === "string"
      && !conclusionChoiceReferences(patch.value).includes(nextCorrect.toUpperCase()))
      throw new Error(`${path} must update its conclusion to the new correct choice ${nextCorrect}.`);
  }
}
