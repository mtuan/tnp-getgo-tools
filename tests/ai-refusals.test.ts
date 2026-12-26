import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { aiRefusalReason, AiRefusedError, RefusalStreak } from "../src/features/ai/domain/ai-refusals.js";
import { answerCheckContext, answerCheckCounts, parseAnswerCheckRequest, runAnswerChecks } from "../src/features/ai/main/answer-check-jobs.js";
import type { AiMigrationRuntime } from "../src/features/ai/main/ai-migration-runner.js";
import { aiSkillText } from "../src/features/ai/main/ai-skill.js";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import { aiProviderFailureSentence, classifyAiProviderFailure } from "../src/shared/domain/ai-provider-failure.js";
import type { AiMigrationJob, QuizQuestionRecord } from "../src/shared/domain/models.js";
import en from "../src/shared/localization/en.json" with { type: "json" };
import vi from "../src/shared/localization/vi.json" with { type: "json" };

const refusal = "API Error: Opus 5.5's safeguards flagged this message (https://www.anthropic.com/legal/aup).\n\nDetails: `[reasoning_extraction]`\nExit code: 1";

async function run(t: TestContext, ids: string[], solve: (id: string) => string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ai-refusals-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topic = path.join(root, "content-v3", "GROUP", "topic-a");
  const quiz = path.join(topic, "quizzes", "paper");
  await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
  await fs.writeFile(path.join(topic, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "topic",
    fields: { schemaVersion: 2, id: "topic-a", type: "competition", subject: "math", title: "Topic", order: 0 }, configuration: {} }));
  await fs.writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz",
    fields: { schemaVersion: 2, id: "paper", topicId: "topic-a", type: "competition-paper", title: "Paper", order: 0, grade: "3", round: "main" }, configuration: {} }));
  for (const [order, id] of ids.entries())
    await fs.writeFile(path.join(quiz, "questions", `${id}.json`), JSON.stringify({ schemaVersion: 2, id, order, type: "competition-question", status: "reviewed",
      reviewStages: { static: true, dynamic: true }, text: { en: `Question ${id}`, vi: `Câu ${id}` }, assets: [],
      answer: { type: "input", correct: "7" }, explanation: { en: "Saved", vi: "Saved", images: [] } }));
  const asked: string[] = [];
  const job = { id: "job", scope: "check-answers", aiProviders: ["claude-code"], processed: 0, succeeded: 0, failed: 0, errors: [],
    context: answerCheckContext(parseAnswerCheckRequest({ title: "T", route: "", provider: "claude-code", quizzes: [{ topicId: "topic-a", quizId: "paper", title: "Paper" }] })),
  } as unknown as AiMigrationJob;
  const service = { answerStaticQuestion: async (input: { question: { text_en: string } }) => {
    const id = input.question.text_en.split(" ")[1];
    asked.push(id);
    const answer = solve(id);
    return { correctChoice: "", correctValue: answer, explanation: { en: `The answer is ${answer}.`, vi: `Đáp án là ${answer}.` }, model: "claude-code-cli" };
  } };
  const error = await runAnswerChecks(job, { service, cancelled: false, paused: false } as unknown as AiMigrationRuntime, root, async () => undefined)
    .then(() => undefined, (cause: unknown) => cause);
  return { job, asked, error };
}

const ids = Array.from({ length: 12 }, (_, index) => `q${index + 1}`);

test("three refusals in a row stop an answer check and leave the rest unprocessed", async t => {
  const { job, asked, error } = await run(t, ids, () => { throw new Error(refusal); });
  assert.ok(error instanceof AiRefusedError);
  assert.ok(asked.length < ids.length, `${asked.length} questions were sent`);
  assert.deepEqual([job.errors, answerCheckCounts(job).failed, job.processed], [[], 0, 0]);
  const failures = classifyAiProviderFailure(error.message)!;
  assert.deepEqual(failures, [{ kind: "refused", provider: "claude-code", reason: "reasoning_extraction" }]);
  assert.match(aiProviderFailureSentence(failures[0], en.aiProvider), /^Claude Code refused .*reasoning_extraction/);
  assert.match(aiProviderFailureSentence(failures[0], vi.aiProvider), /^Claude Code từ chối .*reasoning_extraction/);
});

test("ordinary failures do not stop an answer check", async t => {
  const { job, asked, error } = await run(t, ids, () => { throw new Error("Claude Code CLI timed out after 10 minutes."); });
  assert.deepEqual([error, asked.length, job.errors.length, answerCheckCounts(job).failed], [undefined, 12, 12, 12]);
});

test("only refusals in a row for the same reason count", () => {
  assert.equal(aiRefusalReason(refusal), "reasoning_extraction");
  assert.equal(aiRefusalReason("AI returned an incomplete answer proposal."), undefined);
  const streak = new RefusalStreak();
  assert.deepEqual([streak.add("q1", refusal), streak.add("q2", refusal), streak.add("q3"), streak.add("q4", refusal),
    streak.add("q5", refusal), streak.add("q6", refusal)], [false, false, false, false, false, true]);
});

test("an answer check asks for the pupils' explanation, never for the AI's working", async () => {
  let sent = "";
  await solveStaticQuestion({ generate: async (request: unknown) => {
    sent = JSON.stringify(request);
    return { output: { explanation: { en: "The answer is 7.", vi: "Đáp án là 7." }, correctValue: "7", correctChoice: "", doubt: "", aiResponse: "" }, model: "m" };
  } } as never, { question: { question_no: 1, text_en: "3 + 4 = ?", answer: { type: "input" } } as unknown as QuizQuestionRecord, context: { sourceOnly: true, answerCheck: true } });
  const rules = (await aiSkillText(process.cwd(), ["answer-check", "solve"]))!.replace(/<skill-file path="[^"]*explanation-figures[\s\S]*$/, "");
  for (const text of [sent, rules]) assert.doesNotMatch(text, /\b(?:full|your|the|checked) working\b|work first|thought process|your reasoning/i);
});
