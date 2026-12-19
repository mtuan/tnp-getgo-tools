import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadAiSharedContext, sharedContextImageReferences, withAiSharedContext } from "../src/features/ai/main/question-shared-context.js";

async function quizWithContext() {
  const quiz = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-ai-context-"));
  await fs.mkdir(path.join(quiz, "questions"));
  await fs.writeFile(path.join(quiz, "questions", "ctx-fifa-2018.json"), JSON.stringify({
    schemaVersion: 2, id: "ctx-fifa-2018", order: 20.5, type: "competition-question", kind: "context",
    text: { en: "FIFA 2018 results ![table](asset:fifa-table.png)", vi: "Kết quả FIFA 2018" },
    assets: ["asset:fifa-flags.png"], answer: {},
  }));
  return quiz;
}

test("AI requests for a question that uses a context carry the context's text and images", async () => {
  const quiz = await quizWithContext();
  const context = await withAiSharedContext({ contestId: "ITMC" }, quiz, { contextRef: "ctx-fifa-2018" });
  assert.equal(context.contestId, "ITMC");
  assert.equal(context.sharedContext?.id, "ctx-fifa-2018");
  assert.match(context.sharedContext?.text_en ?? "", /FIFA 2018 results/);
  assert.equal(context.sharedContext?.text_vn, "Kết quả FIFA 2018");
  assert.match(context.sharedContext?.instruction ?? "", /part of this question/);
  assert.deepEqual(sharedContextImageReferences(context.sharedContext).sort(), ["asset:fifa-flags.png", "asset:fifa-table.png"]);
});

test("questions without a context, and contexts themselves, get no shared context", async () => {
  const quiz = await quizWithContext();
  assert.equal(await loadAiSharedContext(quiz, {}), undefined);
  assert.equal(await loadAiSharedContext(quiz, { kind: "context", contextRef: "ctx-fifa-2018" }), undefined);
  assert.deepEqual(await withAiSharedContext({ a: 1 }, quiz, {}), { a: 1 });
  assert.deepEqual(sharedContextImageReferences(undefined), []);
});

test("a broken or unsafe context reference fails the AI request instead of solving without it", async () => {
  const quiz = await quizWithContext();
  await assert.rejects(loadAiSharedContext(quiz, { contextRef: "ctx-missing" }), /was not found/);
  await assert.rejects(loadAiSharedContext(quiz, { contextRef: "../quiz" }), /Invalid context reference/);
});
