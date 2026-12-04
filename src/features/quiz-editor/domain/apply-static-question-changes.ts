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
