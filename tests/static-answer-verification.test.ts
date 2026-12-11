import assert from "node:assert/strict";
import test from "node:test";
import { verifyStaticAnswer } from "../src/features/ai/main/static-answer-verification.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import type { QuizQuestionRecord } from "../src/shared/domain/models.js";

const question = {
  question_no: 3, text_en: "2 + 2 = ?", text_vn: "2 + 2 = ?", image_datas: [],
  answer: { type: "choice", choices: { A: 4, B: 5 }, correct: "A" },
  explanation: { en: "2 + 2 = 4.", vi: "2 + 2 = 4." },
} as unknown as QuizQuestionRecord;

function provider(output: unknown, seen: { payload?: Record<string, unknown> } = {}) {
  return { generate: async (request: { payload: Record<string, unknown> }) => { seen.payload = request.payload; return { output, model: "test" }; } } as unknown as CliAiProvider;
}

test("verification sends the stored explanations and leaves a correct question unchanged", async () => {
  const seen: { payload?: Record<string, unknown> } = {};
  const result = await verifyStaticAnswer(provider({ verdict: "correct", reason: "4", correctChoice: "", correctValue: "", explanation: { en: "", vi: "" } }, seen), { question });
  assert.deepEqual((seen.payload?.question as { explanation: unknown }).explanation, question.explanation);
  assert.equal(result.verdict, "correct");
  assert.equal(result.answerOnly, true);
  assert.equal(result.correctChoice, "A");
});

test("needs review keeps the stored answer and a fix needs complete explanations", async () => {
  const review = await verifyStaticAnswer(provider({ verdict: "needs_review", reason: "Two choices fit.", correctChoice: "", correctValue: "", explanation: { en: "", vi: "" } }), { question });
  assert.equal(review.verdict, "needs_review");
  assert.equal(review.answerOnly, true);
  await assert.rejects(verifyStaticAnswer(provider({ verdict: "fixed", reason: "x", correctChoice: "B", correctValue: "5", explanation: { en: "", vi: "" } }), { question }));
  const fixed = await verifyStaticAnswer(provider({ verdict: "fixed", reason: "x", correctChoice: "B", correctValue: "5", explanation: { en: "e", vi: "v" } }), { question });
  assert.equal(fixed.correctChoice, "B");
  assert.equal(fixed.answerOnly, undefined);
});
