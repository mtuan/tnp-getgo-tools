import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset";
import { formatAuthoringChoice, questionService } from "../components/question-service";
import { normalizeQuestionDraft } from "./normalize-question";
import { contentValuesEqual } from "./question-comparison";
import { formatQuestionCode, questionHasDynamicParams } from "./question-dynamics";
import { originStaticDifferences, replaceManagerStaticFromOrigin } from "./static-dynamic-origin";

const promptFields = ["text_en", "text_vn"] as const;
const inlineFigures = /!\[[^\]\r\n]*\]\(asset:[^\s)]+\)/gu;
const withoutFigures = (value: unknown) => typeof value === "string"
  ? value.replace(inlineFigures, " ").replace(/\s+/gu, " ").trim() : value;

export async function normalizeQuestionWithDynamic(record: ContestQuizQuestionRecord, sharedCode: string) {
  const draft = normalizeQuestionDraft(record);
  const dynamic = record.advancedDynamic;
  if (!dynamic) return { draft, dynamicNeedsReview: false };

  try {
    const original = (await questionService.generateDynamic(record, true, sharedCode)).question;
    const origin = replaceManagerStaticFromOrigin(record, original);
    const target = normalizeQuestionDraft(origin);
    const staticMatches = promptFields.every(field =>
      withoutFigures(target[field]) === withoutFigures(draft[field]));
    const imagesDiffer = !contentValuesEqual(target.image_datas, draft.image_datas)
      || promptFields.some(field => {
        const dynamicImages = inlineImageAssetReferences(String(target[field] ?? ""));
        const staticImages = inlineImageAssetReferences(String(draft[field] ?? ""));
        return !contentValuesEqual(dynamicImages, staticImages)
          || (staticMatches && staticImages.length > 0 && target[field] !== draft[field]);
      });
    if (imagesDiffer && staticMatches) {
      for (const field of promptFields) target[field] = draft[field];
      target.image_datas = draft.image_datas;
    }
    // Keep the authored answers and category. Question normalization never re-selects an answer.
    target.answer = origin.answer;
    const changes = ["text_en", "text_vn", "image_datas", "explanation"] as const;
    if (changes.every(field => contentValuesEqual(target[field], origin[field])))
      return { draft, dynamicNeedsReview: imagesDiffer };
    if (questionHasDynamicParams(dynamic))
      return { draft, dynamicNeedsReview: true };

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
