import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { competitionQuestionV2Schema, sanitizeContentV2Question } from "../src/features/topics/domain/content-v2.js";
import { appendStaticReviewHistory } from "../src/features/topics/domain/static-review-history.js";

const base = competitionQuestionV2Schema.parse({
  schemaVersion: 2,
  id: "q1",
  order: 1,
  status: "draft",
  type: "competition-question",
  reviewStages: { static: true, dynamic: true },
  text: { en: "Before", vi: "Trước" },
  assets: [],
  answer: { type: "single_choice", correct: "A", choices: { A: 1, B: 2 } },
});

test("records exact before and after static content and clears static review", () => {
  const next = competitionQuestionV2Schema.parse({
    ...base,
    text: { ...base.text, en: "After" },
  });
  const result = appendStaticReviewHistory(base, next, "2026-12-06T10:40:00.000Z");
  assert.equal(result.reviewStages?.static, false);
  assert.equal(result.reviewStages?.dynamic, true);
  assert.equal(result.staticReviewHistory?.length, 1);
  assert.equal(result.staticReviewHistory?.[0]?.before.text.en, "Before");
  assert.equal(result.staticReviewHistory?.[0]?.after.text.en, "After");
});

test("does not add history for dynamic-only or review-only changes", () => {
  const result = appendStaticReviewHistory(base, {
    ...base,
    reviewStages: { static: false, dynamic: false },
    dynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: "({}) => ({})",
      originParamsTs: "{}",
      explanationGeneratorTs: "({}) => ({})",
    },
  }, "2026-12-06T10:40:00.000Z");
  assert.equal(result.staticReviewHistory, undefined);
});

test("marks pending history reviewed when static review is completed", () => {
  const changed = appendStaticReviewHistory(base, {
    ...base,
    text: { ...base.text, en: "After" },
  }, "2026-12-06T10:40:00.000Z");
  const reviewed = appendStaticReviewHistory(changed, {
    ...changed,
    reviewStages: { static: true, dynamic: true },
  }, "2026-12-06T11:00:00.000Z");
  assert.equal(reviewed.staticReviewHistory?.[0]?.reviewedAt, "2026-12-06T11:00:00.000Z");
});

test("passes static review history into the editor record", () => {
  const adapter = readFileSync(new URL(
    "../src/features/topics/pages/ContentV2QuizManager.tsx",
    import.meta.url,
  ), "utf8");
  assert.match(adapter, /staticReviewHistory: question\.staticReviewHistory/);
});

test("dynamic explanation revisions survive authoring parsing but are excluded from published content", () => {
  const summary = { parameterizedValues: [], explanation: "Before", assumptions: [], warnings: [], confidence: 1 };
  const proposal = { ...summary, paramsGeneratorTs: "() => ({})", questionGeneratorTs: "() => ({})", originParamsTs: "{}", explanationGeneratorTs: "() => ({ en: 'Before' })" };
  const aiResponse = { proposal, generatedAt: "2026-12-08T00:00:00.000Z", model: "baseline", usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 } };
  const aiFixHistory = [{ ...aiResponse, proposal: { ...proposal, explanationGeneratorTs: "() => ({ en: 'After' })" }, changes: [{ field: "explanationGeneratorTs" as const, source: "() => ({ en: 'After' })", reason: "Clearer" }], explanation: "Clearer", summary, warnings: [], staticQuestionChanges: [] }];
  const parsed = competitionQuestionV2Schema.parse({ ...base, aiResponse, aiFixHistory });
  assert.deepEqual(parsed.aiResponse, aiResponse);
  assert.deepEqual(parsed.aiFixHistory, aiFixHistory);
  const published = sanitizeContentV2Question(parsed);
  assert.equal("aiResponse" in published, false);
  assert.equal("aiFixHistory" in published, false);
});

test("an added translation keeps the review status and leaves nothing waiting for review", () => {
  const next = competitionQuestionV2Schema.parse({ ...base, status: "reviewed", answer: { ...base.answer, choices_vn: { A: "Một" } } });
  const reviewed = appendStaticReviewHistory({ ...base, status: "reviewed" }, next, "2026-12-30T10:40:00.000Z", true);
  assert.equal(reviewed.status, "reviewed");
  assert.deepEqual(reviewed.reviewStages, { static: true, dynamic: true });
  assert.equal(reviewed.staticReviewHistory?.[0]?.reviewedAt, "2026-12-30T10:40:00.000Z");
  const draft = { ...base, reviewStages: { static: false, dynamic: false } };
  const unreviewed = appendStaticReviewHistory(draft, { ...next, ...{ status: "draft" as const } }, "2026-12-30T10:40:00.000Z", true);
  assert.deepEqual(unreviewed.reviewStages, { static: false, dynamic: false });
  assert.equal(unreviewed.staticReviewHistory?.[0]?.reviewedAt, undefined);
});
