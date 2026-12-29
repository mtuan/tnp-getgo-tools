import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset";
import { formatAuthoringChoice, questionService, type RuntimeQuestion } from "../components/question-service";
import { defaultQuestionNormalization, normalizeQuestionDraft } from "./normalize-question";
import { contentValuesEqual } from "./question-comparison";
import { formatQuestionCode, questionHasDynamicParams } from "./question-dynamics";
import { vietnameseChoicesOf } from "./vietnamese-choices";
import { withoutVietnameseOptions } from "./vietnamese-prompt-options";
import { originStaticDifferences, replaceManagerStaticFromOrigin } from "./static-dynamic-origin";

const promptFields = ["text_en", "text_vn"] as const;
const inlineFigures = /!\[[^\]\r\n]*\]\(asset:[^\s)]+\)/gu;
const withoutFigures = (value: unknown) => typeof value === "string"
  ? value.replace(inlineFigures, " ").replace(/\s+/gu, " ").trim() : value;

async function trimDynamicVietnameseOptions(record: ContestQuizQuestionRecord, original: RuntimeQuestion, sharedCode: string) {
  const dynamic = record.advancedDynamic;
  const stem = withoutVietnameseOptions(original.text_vn, original.text_en, original.answer.choices);
  if (!dynamic || !stem) return undefined;

  const { applyEdits, directVietnameseOptionEdits } = await import("./dynamic-prompt-edits");
  const source = dynamic.questionGeneratorTs;
  for (const edit of directVietnameseOptionEdits(source, stem)) {
    const { compiledJs: _compiled, ...fields } = dynamic;
    const candidate = await formatQuestionCode({
      ...record,
      advancedDynamic: { ...fields, questionGeneratorTs: applyEdits(source, [edit]) },
    }) as ContestQuizQuestionRecord;
    const generated = (await questionService.generateDynamic(candidate, true, sharedCode)).question;
    if (contentValuesEqual(generated, { ...original, text_vn: stem })) return { candidate, generated };
  }
  return undefined;
}

export async function normalizeQuestionWithDynamic(record: ContestQuizQuestionRecord, sharedCode: string, rules = defaultQuestionNormalization) {
  const draft = normalizeQuestionDraft(record, rules);
  const dynamic = record.advancedDynamic;
  if (!dynamic) return { draft, dynamicNeedsReview: false };

  try {
    const original = (await questionService.generateDynamic(record, true, sharedCode)).question;
    const origin = replaceManagerStaticFromOrigin(record, original);
    const target = normalizeQuestionDraft(origin, rules);
    const staticMatches = promptFields.every(field =>
      withoutFigures(target[field]) === withoutFigures(draft[field]));
    const imagesDiffer = rules.dynamicFigures && (!contentValuesEqual(target.image_datas ?? [], draft.image_datas ?? [])
      || promptFields.some(field => {
        const dynamicImages = inlineImageAssetReferences(String(target[field] ?? ""));
        const staticImages = inlineImageAssetReferences(String(draft[field] ?? ""));
        return !contentValuesEqual(dynamicImages, staticImages)
          || (staticMatches && staticImages.length > 0 && target[field] !== draft[field]);
      }));
    if (imagesDiffer && staticMatches) {
      for (const field of promptFields) target[field] = draft[field];
      target.image_datas = draft.image_datas;
    }
    // Keep the authored answers and category. Question normalization never re-selects an answer.
    // Options found under the Vietnamese text are the exception: the dynamic version must show them too.
    const movedChoices = !Object.keys(vietnameseChoicesOf(record.answer)).length && Object.keys(vietnameseChoicesOf(draft.answer)).length > 0;
    target.answer = movedChoices ? { ...origin.answer as object, choices_vn: vietnameseChoicesOf(draft.answer) } : origin.answer;
    const changes = ["text_en", "text_vn", "image_datas", "explanation"] as const;
    if (!movedChoices && changes.every(field => contentValuesEqual(target[field], origin[field])))
      return { draft, dynamicNeedsReview: imagesDiffer };
    if (questionHasDynamicParams(dynamic)) {
      const trimmed = rules.vietnameseOptions ? await trimDynamicVietnameseOptions(record, original, sharedCode) : undefined;
      if (!trimmed) return { draft, dynamicNeedsReview: true };
      const { dynamicValidation: _validation, ...next } = draft;
      const trimmedOrigin = replaceManagerStaticFromOrigin(record, trimmed.generated);
      const remaining = changes.some(field => !contentValuesEqual(target[field], trimmedOrigin[field]));
      return { draft: { ...next, advancedDynamic: trimmed.candidate.advancedDynamic }, dynamicNeedsReview: remaining || imagesDiffer || movedChoices };
    }

    const { advancedDynamic: _previous, ...fixedRecord } = target;
    const starter = questionService.createDynamicDraft(fixedRecord);
    const candidate = await formatQuestionCode(starter) as ContestQuizQuestionRecord;
    const generated = (await questionService.generateDynamic(candidate, true, sharedCode)).question;
    if (originStaticDifferences(generated, questionService.loadStatic(target).question, formatAuthoringChoice).length)
      return { draft, dynamicNeedsReview: true };
    const { dynamicValidation: _validation, ...next } = draft;
    return { draft: { ...next, advancedDynamic: candidate.advancedDynamic }, dynamicNeedsReview: imagesDiffer && !staticMatches };
  } catch (error) {
    console.warn("Unable to normalize dynamic question", record.question_no, error);
    return { draft, dynamicNeedsReview: true };
  }
}
