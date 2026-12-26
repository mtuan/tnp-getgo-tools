import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { normalizePdfQuestions } from "../src/features/ai/main/pdf-ai-generation.js";
import { normalizeImportedStaticQuestions } from "../src/features/ai/main/pdf-static-normalize.js";
import { validatePdfDraftQuiz, verifyPdfDraftSource } from "../src/features/ai/main/pdf-draft-validation.js";
import { checkLatexProposal } from "../src/features/ai/domain/latex-proposal.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";
import { undoStaticReviewFields } from "../src/features/quiz-editor/domain/static-review-undo.js";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";

const none = { correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "" };
const choiceQuestion = { question_no: 1, text_en: "Which is greatest?", text_vn: "Số nào lớn nhất?", image_datas: [],
  answer: { type: "image_choice", correct: "B", choices: { A: "asset:a.png", B: "asset:b.png", C: "asset:cat.png" } } } as unknown as ContestQuizQuestionRecord;
const convert = (edits: Array<{ id: string; text: string }>) =>
  applyAiAnswer(choiceQuestion, { ...checkLatexProposal(choiceQuestion, { edits }), ...none }).answer as { type: string; correct: string; choices: Record<string, string> };

test("picture choices become LaTeX with keys, order and correct answer kept", () => {
  const some = convert([{ id: "choices.B", text: "$\\frac{3}{4}$" }, { id: "choices.A", text: "$\\frac{1}{2}$" }]);
  assert.deepEqual(some, { type: "image_choice", correct: "B", choices: { A: "$\\frac{1}{2}$", B: "$\\frac{3}{4}$", C: "asset:cat.png" } });
  assert.deepEqual(Object.keys(some.choices), ["A", "B", "C"]);
  const all = convert([{ id: "choices.A", text: "$1$" }, { id: "choices.B", text: "$2$" }, { id: "choices.C", text: "$\\text{none}$" }]);
  assert.deepEqual([all.type, all.correct], ["text_choice", "B"]);
  // Prose or another picture is not a transcription of the picture.
  assert.deepEqual(convert([{ id: "choices.C", text: "a cat" }]), choiceQuestion.answer);
  assert.deepEqual(convert([{ id: "choices.C", text: "asset:other.png" }]), choiceQuestion.answer);
});

test("PDF import writes math and formula pictures as LaTeX in the solve request, and keeps figures and originals", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-latex-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const folder of ["questions", "assets", "source-extract"]) await fs.mkdir(path.join(directory, folder));
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  await fs.writeFile(path.join(directory, "source.pdf"), "pdf");
  const image = (id: string, name: string) => ({ id, type: "image", page: 1, bbox: [0, 0, 10, 10], asset: `assets/${name}`, sha256: hash(name) });
  const texts: Record<string, string> = { q1: "1. It is known that\nEvaluate\n1 × 9 + 2 × 9", q2: "2. How many cats?", q3: "3. Compute 2 + 3" };
  const elements: Record<string, object[]> = {
    q1: [{ id: "t1", type: "text", page: 1, bbox: [0, 0, 10, 10], text: texts.q1 }, image("i1", "sums.png"), image("i2", "half.png")],
    q2: [{ id: "t2", type: "text", page: 1, bbox: [0, 0, 10, 10], text: texts.q2 }, image("i3", "cats.png")],
    q3: [{ id: "t3", type: "text", page: 1, bbox: [0, 0, 10, 10], text: texts.q3 }],
  };
  for (const name of ["sums.png", "half.png", "cats.png", "table.png"]) await fs.writeFile(path.join(directory, "assets", name), name);
  await fs.writeFile(path.join(directory, "source-extract/document.json"), JSON.stringify({ source: { sha256: hash("pdf") }, pages: [{ elements: Object.values(elements).flat() }] }));
  await fs.writeFile(path.join(directory, "source-extract/question-map.json"), JSON.stringify({ questions: Object.entries(elements).map(([questionId, list]) =>
    ({ questionId, elementIds: list.map(item => (item as { id: string }).id) })) }));
  const picture = "![Figure](asset:sums.png)";
  const originals: Record<string, object> = {
    q1: { text: { en: `It is known that\n${picture}\nEvaluate\n1 × 9 + 2 × 9`, vi: `Biết rằng\n${picture}\nTính\n1 × 9 + 2 × 9` }, assets: [], contextRef: "context-1",
      answer: { type: "image_choice", correct: "A", choices: { A: "asset:half.png" } } },
    q2: { text: { en: "How many cats?", vi: "Có bao nhiêu con mèo?" }, assets: ["asset:cats.png"], answer: { type: "input", correct: "3" } },
    q3: { text: { en: "Compute 2 + 3", vi: "Tính 2 + 3" }, assets: [], answer: { type: "input", correct: "5" } },
    "context-1": { kind: "context", text: { en: "Use this rule.", vi: "Dùng quy tắc này." }, assets: ["asset:table.png"], answer: {} },
  };
  for (const [order, [id, question]] of Object.entries(originals).entries()) await fs.writeFile(path.join(directory, "questions", id + ".json"), JSON.stringify({
    schemaVersion: 2, id, order, type: "competition-question", status: "draft", ...question,
    ...(elements[id] ? { sourceContent: { schemaVersion: 1, document: "source-extract/document.json", pages: [1], rawText: texts[id], elements: elements[id] } } : {}) }));

  const rule = "$$5 \\times 2 = 5 + 6$$";
  const proposals: Record<string, { edits: Array<{ id: string; text: string }>; removed: string[] }> = {
    q1: { removed: ["asset:table.png"], edits: [
      { id: "text_en", text: `It is known that\n${rule}\nEvaluate\n$1 \\times 9 + 2 \\times 9$` }, { id: "text_vn", text: `Biết rằng\n${rule}\nTính\n$1 \\times 9 + 2 \\times 9$` },
      { id: "choices.A", text: "$\\frac{1}{2}$" },
      { id: "context.text_en", text: "Use this rule.\n$a + b = c$" }, { id: "context.text_vn", text: "Dùng quy tắc này.\n$a + b = c$" }] },
    q2: { removed: [], edits: [] },
    // A changed number and a reworded question.
    q3: { removed: [], edits: [{ id: "text_en", text: "Compute $2 + 4$" }, { id: "text_vn", text: "Hãy tính $2 + 3$" }] },
  };
  let calls = 0;
  const provider = { async generate(request: { payload: { task: string; context: { question: { id: string; latexFields: Record<string, string> } } } }) {
    calls++;
    assert.equal(request.payload.task, "solve-and-translate-pdf-question");
    const { id, latexFields } = request.payload.context.question;
    assert.equal("context.text_en" in latexFields, id === "q1");
    const answer = { q1: "A", q2: "3", q3: "5" }[id];
    return { output: { correct: answer, solvable: true, unresolvedReason: "", vi: "", explanationEn: `- It is ${answer}.`, explanationVi: `- Là ${answer}.`,
      latexEdits: proposals[id].edits, removedBodyImages: proposals[id].removed } };
  } };
  type Arguments = Parameters<typeof normalizePdfQuestions>;
  const ids = ["q1", "q2", "q3"];
  await normalizePdfQuestions(directory, ids, provider as unknown as Arguments[2], () => false,
    { activity() {}, async update() {} } as unknown as Arguments[4], undefined, undefined, true);
  assert.equal(calls, 3);
  await normalizeImportedStaticQuestions(directory, ids);
  // The source check compares the transcribed version, so LaTeX neither fails it nor flags the question.
  assert.deepEqual(await verifyPdfDraftSource(directory, ids), []);
  assert.deepEqual((await validatePdfDraftQuiz(directory, [...ids, "context-1"])).issues.filter(issue => !issue.startsWith("quiz.json")), []);

  const [q1, q2, q3, context] = await Promise.all([...ids, "context-1"].map(id => fs.readFile(path.join(directory, "questions", id + ".json"), "utf8").then(JSON.parse)));
  // Normalize joins the short line, as it does for plain text.
  assert.equal(q1.text.en, proposals.q1.edits[0].text.replace("Evaluate\n", "Evaluate "));
  assert.deepEqual(q1.answer, { type: "text_choice", correct: "A", choices: { A: "$\\frac{1}{2}$" } });
  assert.match(q1.feedback.note, /Image replaced by LaTeX: sums\.png, half\.png/);
  assert.equal(q1.reviewStages?.static ?? false, false);
  assert.equal(await fs.readFile(path.join(directory, "assets/sums.png"), "utf8"), "sums.png");
  assert.deepEqual([context.text.en, context.assets], ["Use this rule.\n$a + b = c$", []]);
  assert.deepEqual([q2.text.en, q2.assets, q2.staticReviewHistory], ["How many cats?", ["asset:cats.png"], undefined]);
  assert.deepEqual([q3.text.en, q3.text.vi], ["Compute 2 + 3", "Tính 2 + 3"]);
  assert.match(q3.feedback.note, /Not changed: English text.*Not changed: Vietnamese text/);

  // The review history's undo brings the picture back.
  const record = { question_no: 1, text_en: q1.text.en, text_vn: q1.text.vi, image_datas: q1.assets, answer: q1.answer } as unknown as ContestQuizQuestionRecord;
  const undone = undoStaticReviewFields(record, q1.staticReviewHistory[0], ["text.en", "text.vi", "assets", "answer.type", "answer.choices.A"]);
  assert.match(String(undone.text_en), /asset:sums\.png/);
  assert.deepEqual(undone.answer, { type: "image_choice", correct: "A", choices: { A: "asset:half.png" } });
});
