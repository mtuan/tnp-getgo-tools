import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";

const dynamicCodeFields = [
  "paramsGeneratorTs",
  "questionGeneratorTs",
  "explanationGeneratorTs",
  "originParamsTs",
] as const;

const assetReferencePattern = /asset:[^'"`\s,\)\]\}]+/g;

function assetIdentity(reference: string): string {
  return reference.split(/[?#]/, 1)[0];
}

export function replaceDynamicQuestionAssetReference(
  record: ContestQuizQuestionRecord,
  currentReference: string,
  nextReference: string,
): { record: ContestQuizQuestionRecord; replacements: number } {
  if (!record.advancedDynamic || !currentReference || currentReference === nextReference) {
    return { record, replacements: 0 };
  }
  const exactMatches = dynamicCodeFields.reduce((count, field) => (
    count + (record.advancedDynamic![field].split(currentReference).length - 1)
  ), 0);
  const currentIdentity = assetIdentity(currentReference);
  let replacements = 0;
  const advancedDynamic = { ...record.advancedDynamic };
  for (const field of dynamicCodeFields) {
    const source = advancedDynamic[field];
    if (exactMatches) {
      replacements += source.split(currentReference).length - 1;
      advancedDynamic[field] = source.replaceAll(currentReference, nextReference);
      continue;
    }
    advancedDynamic[field] = source.replace(assetReferencePattern, (candidate) => {
      if (assetIdentity(candidate) !== currentIdentity) return candidate;
      replacements += 1;
      return nextReference;
    });
  }
  return {
    record: replacements ? { ...record, advancedDynamic } : record,
    replacements,
  };
}

export function addDynamicQuestionAssetReferences(
  record: ContestQuizQuestionRecord,
  references: string[],
): { record: ContestQuizQuestionRecord; additions: number } {
  if (!record.advancedDynamic) return { record, additions: 0 };
  const uniqueReferences = Array.from(new Set(references.filter(Boolean)));
  if (!uniqueReferences.length) return { record, additions: 0 };

  const source = record.advancedDynamic.questionGeneratorTs;
  const imageProperty = /(^[ \t]*)image_datas\s*:\s*\[([\s\S]*?)\](\s*,?)/m;
  const match = imageProperty.exec(source);
  let questionGeneratorTs: string;
  let additions: string[];

  if (match) {
    const existingIdentities = new Set(
      (match[2].match(assetReferencePattern) ?? []).map(assetIdentity),
    );
    additions = uniqueReferences.filter(
      (reference) => !existingIdentities.has(assetIdentity(reference)),
    );
    if (!additions.length) return { record, additions: 0 };
    const body = match[2].trim().replace(/,\s*$/, "");
    const values = [body, ...additions.map((reference) => JSON.stringify(reference))]
      .filter(Boolean)
      .join(", ");
    questionGeneratorTs = source.replace(
      imageProperty,
      `${match[1]}image_datas: [${values}]${match[3]}`,
    );
  } else {
    additions = uniqueReferences;
    const answerProperty = /^([ \t]*)answer(?:\s*:|\s*,)/m;
    if (!answerProperty.test(source)) return { record, additions: 0 };
    questionGeneratorTs = source.replace(
      answerProperty,
      (answer, indentation: string) =>
        `${indentation}image_datas: [${additions.map((reference) => JSON.stringify(reference)).join(", ")}],\n${answer}`,
    );
  }

  return {
    record: {
      ...record,
      advancedDynamic: {
        ...record.advancedDynamic,
        questionGeneratorTs,
      },
    },
    additions: additions.length,
  };
}
