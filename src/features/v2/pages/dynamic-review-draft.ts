import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { questionService } from "../../quiz-editor/components/question-service";
import { formatQuestionCode } from "../../quiz-editor/domain/question-dynamics";
import { withQuestionStatus } from "../../quiz-editor/domain/question-status";

export async function resetDynamicReviewDraft(record: ContestQuizQuestionRecord) {
  const { advancedDynamic: _advancedDynamic, dynamicValidation: _dynamicValidation, ...staticRecord } = record;
  const reset = questionService.createDynamicDraft(staticRecord as ContestQuizQuestionRecord);
  return await formatQuestionCode(withQuestionStatus({
    ...reset,
    reviewStages: { static: Boolean(record.reviewStages?.static), dynamic: false },
  }, "pending")) as ContestQuizQuestionRecord;
}

export async function loadDynamicReviewDraft(record: ContestQuizQuestionRecord, _sharedCode?: string) {
  return record.advancedDynamic ? record : questionService.createDynamicDraft(record);
}
