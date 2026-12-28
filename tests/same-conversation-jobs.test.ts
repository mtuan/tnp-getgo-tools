import assert from "node:assert/strict";
import test from "node:test";
import { sameConversationJobs } from "../src/features/ai/domain/same-conversation-jobs.js";
import type { DynamicQuestionAiJob } from "../src/shared/domain/models.js";

const job = (changes: Partial<DynamicQuestionAiJob> = {}) => ({
  id: "a", operation: "answer", status: "running", createdAt: "2026-12-27T00:00:00Z", ...changes,
} as DynamicQuestionAiJob);

test("a job that only logged more progress draws the same conversation", () => {
  assert.equal(sameConversationJobs([job()], [job({ logs: [{}] as never })]), true);
});

test("a finished, answered or added job draws a new conversation", () => {
  assert.equal(sameConversationJobs([job()], [job({ status: "completed" })]), false);
  assert.equal(sameConversationJobs([job()], [job({ result: { aiResponse: "Done" } as never })]), false);
  assert.equal(sameConversationJobs([job()], [job(), job({ id: "b" })]), false);
});
