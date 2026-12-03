import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { formatAuthoringChoice, questionService } from "../../quiz-editor/components/question-service";
import { normalizedRenderedText, questionContentMatchResult } from "../../quiz-editor/domain/question-comparison";
import { formatQuestionCode, originParamsValueFromEditor, questionHasDynamicParams } from "../../quiz-editor/domain/question-dynamics";
import { withQuestionStatus } from "../../quiz-editor/domain/question-status";

export async function resetDynamicReviewDraft(record: ContestQuizQuestionRecord) {
  const { advancedDynamic: _advancedDynamic, ...staticRecord } = record;
  const reset = questionService.createDynamicDraft(staticRecord as ContestQuizQuestionRecord);
  return await formatQuestionCode(withQuestionStatus({
    ...reset,
    reviewStages: { static: Boolean(record.reviewStages?.static), dynamic: false },
  }, "pending")) as ContestQuizQuestionRecord;
}

export async function loadDynamicReviewDraft(record: ContestQuizQuestionRecord, sharedCode?: string) {
  const fields = record.advancedDynamic;
  if (!fields) return questionService.createDynamicDraft(record);
  const origin = originParamsValueFromEditor(fields.originParamsTs ?? "");
  if ((origin && !/^\{\s*\}$/.test(origin)) || questionHasDynamicParams(fields)) return record;

  const generated = await questionService.generateDynamic(record, true, sharedCode).catch(() => null);
  if (generated) {
    const original = questionService.loadStatic(record).question;
    const dynamic = generated.question;
    const match = questionContentMatchResult(dynamic, original, formatAuthoringChoice);
    if (match.english && match.vietnamese
      && JSON.stringify(dynamic.image_datas ?? []) === JSON.stringify(original.image_datas ?? [])
      && normalizedRenderedText(dynamic.explanation?.en) === normalizedRenderedText(original.explanation?.en)
      && normalizedRenderedText(dynamic.explanation?.vi) === normalizedRenderedText(original.explanation?.vi))
      return record;
  }
  return resetDynamicReviewDraft(record);
}
