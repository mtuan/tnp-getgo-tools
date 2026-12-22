import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { writePdfImportContexts } from "../src/features/ai/main/pdf-import-contexts.js";
import { contentV2QuestionSchema } from "../src/features/topics/domain/content-v2.js";

async function importedQuiz(numbers: number[]) {
  const quiz = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-contexts-"));
  await fs.mkdir(path.join(quiz, "questions"));
  for (const [order, number] of numbers.entries())
    await fs.writeFile(path.join(quiz, "questions", `q${number}.json`), JSON.stringify({ id: `q${number}`, order, text: { en: `Q${number}` } }));
  return { quiz, placed: numbers.map((number, order) => ({ number, questionId: `q${number}`, order })) };
}
const read = async (quiz: string, id: string) => JSON.parse(await fs.readFile(path.join(quiz, "questions", `${id}.json`), "utf8"));

test("a shared lead-in becomes a context question before its first question, linked from each question that uses it", async () => {
  const { quiz, placed } = await importedQuiz([21, 22, 23, 24, 25]);
  const result = await writePdfImportContexts(quiz, [{
    key: "FIFA 2018", text: "Use the following information for questions 22 to 24.\nFrance won.", textVi: "", elementIds: ["p5-text-1", "p5-text-9"], questions: [22, 23, 24],
  }], placed, new Set(["p5-text-1", "p5-text-2"]), new Set(["p5-text-2"]));
  assert.deepEqual(result.written, [{ id: "ctx-fifa-2018", elementIds: ["p5-text-1"], questionIds: ["q22", "q23", "q24"] }]);
  assert.match(result.warnings.join(" "), /p5-text-9/);
  const context = await read(quiz, "ctx-fifa-2018");
  assert.equal(context.kind, "context");
  assert.equal(context.order, 0.5);
  assert.deepEqual(context.answer, {});
  assert.match(context.text.en, /France won/);
  assert.equal(context.text.vi, undefined);
  for (const id of ["q22", "q23", "q24"]) assert.equal((await read(quiz, id)).contextRef, "ctx-fifa-2018");
  assert.equal((await read(quiz, "q21")).contextRef, undefined);
  assert.equal((await read(quiz, "q25")).contextRef, undefined);
});

test("contexts with no text or no imported questions are skipped, and a question links to one context only", async () => {
  const { quiz, placed } = await importedQuiz([1, 2]);
  const result = await writePdfImportContexts(quiz, [
    { key: "a", text: "Story A", textVi: "Truyện A", elementIds: [], questions: [1, 2] },
    { key: "a", text: "Story B", textVi: "", elementIds: [], questions: [2] },
    { key: "", text: "  ", textVi: "", elementIds: [], questions: [1] },
    { key: "c", text: "Missing", textVi: "", elementIds: [], questions: [9] },
  ], placed, new Set(), new Set());
  assert.deepEqual(result.written.map(item => item.id), ["ctx-a"]);
  assert.equal((await read(quiz, "ctx-a")).text.vi, "Truyện A");
  assert.equal(result.warnings.length, 3);
});

test("a context before the first question can be loaded", async () => {
  const { quiz, placed } = await importedQuiz([1, 2]);
  await writePdfImportContexts(quiz, [{ key: "story", text: "Story", textVi: "", elementIds: [], questions: [1, 2] }], placed, new Set(), new Set());
  const context = contentV2QuestionSchema.parse(await read(quiz, "ctx-story"));
  assert.equal(context.order, -0.5);
});

test("a context is placed where the paper prints it, not at the first question that uses it", async () => {
  const { quiz, placed } = await importedQuiz([21, 22, 23, 24]);
  await writePdfImportContexts(quiz, [
    { key: "a", text: "Story A", textVi: "", elementIds: [], questions: [21, 23], printedBefore: 21 },
    { key: "b", text: "Story B", textVi: "", elementIds: [], questions: [24], printedBefore: 23 },
    { key: "c", text: "Story C", textVi: "", elementIds: [], questions: [22], printedBefore: 23 },
  ], placed, new Set(), new Set());
  assert.equal((await read(quiz, "ctx-b")).order, 1.5);
  // Never after a question that uses it.
  assert.equal((await read(quiz, "ctx-c")).order, 0.5);
});

test("in a PDF with several exams, a context links the questions of its own exam", async () => {
  const { quiz } = await importedQuiz([1, 2]);
  const placed = [{ number: 1, questionId: "q1", order: 0, exam: 1 }, { number: 1, questionId: "q2", order: 1, exam: 2 }];
  await writePdfImportContexts(quiz, [{ key: "b", text: "Story", textVi: "", elementIds: [], questions: [1], printedBefore: 1, exam: 2 }],
    placed, new Set(), new Set());
  assert.equal((await read(quiz, "q1")).contextRef, undefined);
  assert.equal((await read(quiz, "q2")).contextRef, "ctx-b");
  assert.equal((await read(quiz, "ctx-b")).order, 0.5);
});
