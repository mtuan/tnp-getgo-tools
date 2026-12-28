import type { DynamicQuestionAiJob } from "../../../shared/domain/models.js";

/** What a conversation shows of a job. Its request never changes, and its logs and steps are not shown. */
const shownState = (job: DynamicQuestionAiJob) => JSON.stringify([
  job.id, job.status, job.draftStatus, job.startedAt, job.finishedAt, job.error, job.autoSaved, job.draftReason,
  job.aiProviders, job.rejected, job.result,
]);

/** True when two reads of the job list would draw the same conversation. */
export function sameConversationJobs(current: readonly DynamicQuestionAiJob[], next: readonly DynamicQuestionAiJob[]): boolean {
  return current.length === next.length && current.every((job, index) => shownState(job) === shownState(next[index]));
}
