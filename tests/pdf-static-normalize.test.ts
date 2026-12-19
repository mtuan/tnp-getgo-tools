import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { normalizeImportedStaticQuestions } from "../src/features/ai/main/pdf-static-normalize.js";

test("a PDF import runs Normalize on the static questions it wrote", async () => {
  const quiz = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-static-normalize-"));
  try {
    await fs.mkdir(path.join(quiz, "questions"));
    await fs.mkdir(path.join(quiz, "assets"));
    await fs.writeFile(path.join(quiz, "assets", "page-001-image-004.png"), "");
    const question = {
      id: "q2", order: 1, status: "draft", feedback: { issues: ["wrong-question"] },
      text: { en: "Which  signs?", vi: "Dấu  nào?" }, assets: ["asset:page-001-image-004.png"],
      answer: { type: "text_choice", choices: { A: "+ for image:p1-image-4", B: "× for 2" }, correct: "A" },
      explanation: { en: "Multiply first.", images: [] },
    };
    await fs.writeFile(path.join(quiz, "questions", "q2.json"), JSON.stringify(question));
    await fs.writeFile(path.join(quiz, "questions", "q3.json"), JSON.stringify({ ...question, id: "q3", text: { en: "Clean." }, assets: [],
      answer: { type: "text_choice", choices: { A: "1", B: "2" }, correct: "A" } }));
    assert.deepEqual(await normalizeImportedStaticQuestions(quiz, ["q2", "q3"]), ["q2"]);
    const saved = JSON.parse(await fs.readFile(path.join(quiz, "questions", "q2.json"), "utf8"));
    assert.deepEqual(saved.text, { en: "Which signs?", vi: "Dấu nào?" });
    assert.deepEqual(saved.assets, []);
    assert.equal(saved.answer.choices.A, "\\+ for ![Figure](asset:page-001-image-004.png)");
    assert.deepEqual(saved.feedback, question.feedback);
    assert.equal(saved.status, "draft");
    assert.deepEqual(await normalizeImportedStaticQuestions(quiz, ["q2", "q3"]), []);
  } finally {
    await fs.rm(quiz, { recursive: true, force: true });
  }
});
