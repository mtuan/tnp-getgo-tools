import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hasCompleteV3DynamicQuestions, validateV3DynamicQuestions } from "../src/features/ai/main/content-v3-dynamic.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";

test("V3 validation keeps passing repairs and records repeated failures for review", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-v3-validation-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const questions = path.join(directory, "questions");
  await fs.mkdir(questions);
  await fs.writeFile(path.join(directory, "quiz.json"), JSON.stringify({
    schemaVersion: 2, type: "competition-paper", id: "paper", topicId: "math",
    title: "Math", grade: "1", round: "1", year: "2024", sharedCode: "const limit = 3;",
  }));
  const source = {
    paramsGeneratorTs: "() => ({ value: QB.rnd.int(1, NaN) })",
    originParamsTs: "{ value: 1 }",
    questionGeneratorTs: "({ value }) => ({ question_no: 1, text_en: 'Find ' + value, answer: QB.answer.input(value) })",
    explanationGeneratorTs: "() => ({ en: 'Solution' })",
    compiledJs: "prior compiled code",
  };
  for (const id of ["q1", "q2"]) await fs.writeFile(path.join(questions, id + ".json"), JSON.stringify({
    schemaVersion: 2, id, type: "competition-question", order: 0, status: "reviewed",
    text: { en: "Find 1" }, answer: { type: "input", correct: 1 }, dynamic: source,
  }));
  const diagnostic = "Random sample 1: Random integer bounds must be finite numbers";
  let repairs = 0;
  const codex = { async generate() {
    repairs++;
    return {
      model: "test", usage: {},
      output: {
        changes: [{ field: "paramsGeneratorTs", source: "() => ({ value: QB.rnd.int(1, limit) })", reason: "Use a finite bound." }],
        summary: { parameterizedValues: [], explanation: "Fixed the random parameter bounds.", warnings: [], assumptions: [], confidence: 1 },
        explanation: "Replaced the invalid bound.", warnings: [],
      },
    };
  } } as unknown as CliAiProvider;
  assert.equal(await hasCompleteV3DynamicQuestions(directory), false);
  const attempts: number[] = [];
  const failures = await validateV3DynamicQuestions(directory, codex, async ({ record, quizSharedCode }) => {
    assert.equal(quizSharedCode, "const limit = 3;");
    attempts.push(Number(record.question_no));
    return record.question_no === 1 && record.advancedDynamic!.paramsGeneratorTs.includes("1, limit")
      ? { status: "passed" } : { status: "error", diagnostics: [diagnostic] };
  }, () => false, async () => {});
  assert.equal(failures, 1);
  assert.equal(repairs, 2);
  assert.deepEqual(attempts, [1, 1, 2, 2]);
  const fixed = JSON.parse(await fs.readFile(path.join(questions, "q1.json"), "utf8"));
  assert.equal(fixed.dynamicValidation.status, "passed");
  assert.match(fixed.dynamic.paramsGeneratorTs, /1, limit/);
  assert.notEqual(fixed.dynamic.compiledJs, source.compiledJs);
  const failed = JSON.parse(await fs.readFile(path.join(questions, "q2.json"), "utf8"));
  assert.deepEqual(failed.dynamic, source);
  assert.deepEqual(failed.dynamicValidation, { status: "error", diagnostics: [diagnostic, "After AI repair: " + diagnostic] });
  assert.deepEqual(failed.reviewStages, { static: true, dynamic: false });
});

test("the preview worker accepts a partial original match and catches invalid random bounds", async (t) => {
  const replies: Array<{ id: number; ok: boolean; error?: { message: string } }> = [];
  const worker = { postMessage: (result: typeof replies[number]) => replies.push(result) } as {
    postMessage(result: typeof replies[number]): void;
    onmessage(event: { data: unknown }): Promise<void>;
  };
  Object.defineProperty(globalThis, "self", { value: worker, configurable: true });
  t.after(() => Reflect.deleteProperty(globalThis, "self"));
  await import("../src/features/quiz-editor/components/dynamic-generation.worker.js");
  const record = {
    question_no: 1, text_en: "Find 46 metres", text_vn: "Đề gốc",
    explanation: { en: "Solution" },
    answer: { type: "input", correct: 46 },
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ value: QB.rnd.int(1, NaN) })",
      originParamsTs: "{ value: 46 }",
      questionGeneratorTs: "({ value }) => ({ question_no: 1, text_en: 'Find ' + value + ' metres', text_vn: 'Bản dịch mới', answer: QB.answer.input(value) })",
      explanationGeneratorTs: "() => ({ en: 'Solution' })",
    },
  };
  await worker.onmessage({ data: { id: 1, record, quizSharedCode: "", validate: true, original: true } });
  await worker.onmessage({ data: { id: 2, record, quizSharedCode: "", validate: true, original: false } });
  await worker.onmessage({ data: { id: 3, record: { ...record, text_en: "Find 49 metres" }, quizSharedCode: "", validate: true, original: true } });
  assert.equal(replies[0]?.ok, true, replies[0]?.error?.message);
  assert.match(replies[1]?.error?.message ?? "", /Random integer bounds must be finite numbers/);
  assert.match(replies[2]?.error?.message ?? "", /did not reproduce the static question/);
  await worker.onmessage({ data: { id: 4, record, quizSharedCode: "", validate: true, original: true, requireExactOrigin: true } });
  assert.match(replies[3]?.error?.message ?? "", /text_vn/);
  await worker.onmessage({ data: { id: 5, record: { ...record, text_vn: "Bản dịch mới", explanation: { en: "Solution " } }, quizSharedCode: "", validate: true, original: true, requireExactOrigin: true } });
  assert.match(replies[4]?.error?.message ?? "", /explanation\.en/);
});
