import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";

export function completeAiImageDimensions<T>(value: T, dimensions: Map<string, number[]>, existingAssets?: ReadonlySet<string>): T {
  if (typeof value === "string") return value.replace(/asset:([^\s"'`?\\)\]}]+)(\?[^\s"'`\\)\]}]+)?/g, (full, filename, query) => {
    const size = dimensions.get(filename);
    if (!size?.every(number => Number.isFinite(number) && number > 0)) return full;
    const params = new URLSearchParams(query?.slice(1));
    // An explicit valid size is user/author intent. Labels alone are not geometry.
    if (!existingAssets || existingAssets.has(filename)) {
      if (Number(params.get("width")) > 0 && Number(params.get("height")) > 0) return full;
      if (params.get("size") === "original" || Number(params.get("scale")) > 0) return full;
    }
    params.delete("scale");
    params.set("width", String(Math.max(1, Math.round(size[0]))));
    params.set("height", String(Math.max(1, Math.round(size[1]))));
    params.set("size", "custom");
    return `asset:${filename}?${params}`;
  }) as T;
  if (Array.isArray(value)) return value.map(item => completeAiImageDimensions(item, dimensions, existingAssets)) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key,
    ["aiResponse", "sourceContent", "logs", "request"].includes(key) ? child : completeAiImageDimensions(child, dimensions, existingAssets),
  ])) as T;
}

export function completeAiSiblingChoiceDimensions(result: StaticQuestionAnswerResult, question: ContestQuizQuestionRecord, dimensions: Map<string, number[]>): StaticQuestionAnswerResult {
  const normalized = completeAiImageDimensions(result, dimensions, questionImageFilenames(question));
  if (!normalized.revision && !normalized.imageRevision) return normalized;
  const answer = question.answer as { choices?: Record<string, unknown> } | undefined;
  for (const [key, original] of Object.entries(answer?.choices ?? {})) {
    if (typeof original !== "string") continue;
    const revised = normalized.revision?.choices.find(choice => choice.key === key);
    const current = revised?.value ?? normalized.imageRevision?.choices[key] ?? original;
    const value = completeAiImageDimensions(current, dimensions);
    if (value === current) continue;
    if (normalized.revision) {
      if (revised) revised.value = value;
      else normalized.revision.choices.push({ key, value });
    } else if (normalized.imageRevision) normalized.imageRevision.choices[key] = value;
  }
  return normalized;
}

export function questionImageFilenames(question: ContestQuizQuestionRecord): Set<string> {
  const { text_en, text_vn, image_datas, answer, explanation } = question;
  return new Set(Array.from(JSON.stringify([text_en, text_vn, image_datas, answer, explanation])
    .matchAll(/asset:([^\s"'`?\\)\]}]+)(\?[^\s"'`\\)\]}]+)?/g), match => match[1]));
}
