import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { finishExplanation, learnerDescription, normalizePdfQuestions, stripAppendedChoices } from "../src/features/ai/main/pdf-ai-generation.js";
import { verifyPdfDraftSource } from "../src/features/ai/main/pdf-draft-validation.js";
import { collectValidScanRegions, importFeedbackIssues, pdfImportGapWarning, pdfImportProblems, pdfTranscriptionMatches, sourceDisplayReference, pdfTranscriptionPages } from "../src/features/ai/main/pdf-import-tolerance.js";

test("PDF transcription rejects a neighboring paper, wrong number, and reordered choices", () => {
  const source = "1) Which number replaces ▲?\nA) 2 B) 3 C) 4";
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["2", "3", "4"], source, 1), true);
  assert.equal(pdfTranscriptionMatches("When does Bernd finish painting?", ["2", "3", "4"], source, 1), false);
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["2", "3", "4"], source, 11), false);
  assert.equal(pdfTranscriptionMatches("Which number replaces ▲?", ["3", "2", "4"], source, 1), false);
});

test("invalid scan mappings become review warnings instead of fatal regions", () => {
  const row = { number: 13, choices: ["", ""], elementIds: ["scan-page-1"], scanFigures: [
    { page: 1, bbox: [10, 20, 30, 40], choice: "A" },
    { page: 1, bbox: [10, 20], choice: "B" },
  ] };
  const warnings = new WeakMap<typeof row, string[]>();
  const regions = collectValidScanRegions([row], [{ id: "scan-page-1", page: 1 }], () => false, warnings);
  assert.deepEqual(regions, [{ page: 1, bbox: [10, 20, 30, 40], choice: "A", key: "row0-q13-scan-0" }]);
  assert.match(warnings.get(row)?.[0] ?? "", /saved without that crop/i);
  assert.deepEqual(importFeedbackIssues(warnings.get(row) ?? [], ""), ["missing-image", "wrong-question", "wrong-answer"]);
});

test("a split fraction must match the printed choice and nearby numerator", () => {
  const elements = [
    { text: "1", bbox: [88, 209, 109, 230], page: 3 },
    { text: "A) 3", bbox: [71, 216, 95, 239], page: 3 },
    { text: "5", bbox: [151, 209, 172, 230], page: 3 },
  ];
  const body = "What fraction is grey?";
  const source = `18) ${body}\n1\n5\nA) 3`;
  assert.equal(pdfTranscriptionMatches(body, ["1/3"], source, 18, elements), true);
  assert.equal(pdfTranscriptionMatches(body, ["5/3"], source, 18, elements), false);
});

test("duplicate scan regions retain the first crop and flag the later draft", () => {
  const first = { number: 1, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const second = { number: 2, choices: [""], elementIds: ["scan"], scanFigures: [{ page: 1, bbox: [1, 2, 3, 4], choice: "A" }] };
  const warnings = new WeakMap<typeof first, string[]>();
  assert.equal(collectValidScanRegions([first, second], [{ id: "scan", page: 1 }], () => false, warnings).length, 1);
  assert.match(warnings.get(second)?.[0] ?? "", /duplicates Q1 A/i);
});

test("the final PDF save check flags wording, missing and substituted artwork, and keeps the question", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-source-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await Promise.all(["assets", "questions", "source-extract"].map(folder => fs.mkdir(path.join(directory, folder))));
  const pdf = "selected source PDF";
  const art = "selected source figure";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const writeJson = (file: string, value: unknown) => fs.writeFile(path.join(directory, file), JSON.stringify(value));
  const elements = [
    { id: "p1-text-1", text: "1. Which picture is a cat?" },
    { id: "p1-image-1", type: "image", asset: "assets/cat.png", sha256: hash(art) },
  ];
  await Promise.all([
    fs.writeFile(path.join(directory, "source.pdf"), pdf),
    fs.writeFile(path.join(directory, "assets/cat.png"), art),
    writeJson("source-extract/document.json", { source: { sha256: hash(pdf) }, pages: [{ elements }] }),
    writeJson("source-extract/question-map.json", { questions: [{ questionId: "q1", elementIds: elements.map(element => element.id) }] }),
  ]);
  const writeQuestion = (en: string) => writeJson("questions/q1.json", {
    text: { en: `${en} ![Diagram](asset:cat.png?size=custom&width=40&height=30)` },
    sourceContent: { rawText: en, elements },
  });
  await writeQuestion("Which picture is a cat?");
  await verifyPdfDraftSource(directory, ["q1"]);
  await writeQuestion("How many balloons will the darts hit?");
  await writeJson("questions/q2.json", { status: "draft", text: { en: "" }, feedback: { issues: ["missing-image"] } });
  const untouched = await fs.readFile(path.join(directory, "questions/q2.json"), "utf8");
  assert.deepEqual(await verifyPdfDraftSource(directory, ["q1", "q2"]), ["q1"]);
  const flaggedFile = path.join(directory, "questions/q1.json");
  const flagged = JSON.parse(await fs.readFile(flaggedFile, "utf8"));
  assert.equal(flagged.status, "draft");
  assert.deepEqual(flagged.feedback.issues, ["wrong-question"]);
  assert.match(flagged.feedback.note, /Source transcription needs review/);
  assert.equal(await fs.readFile(path.join(directory, "questions/q2.json"), "utf8"), untouched);
  const flaggedBytes = await fs.readFile(flaggedFile, "utf8");
  assert.deepEqual(await verifyPdfDraftSource(directory, ["q1"]), ["q1"]);
  assert.equal(await fs.readFile(flaggedFile, "utf8"), flaggedBytes);
  await writeJson("questions/q1.json", {
    text: { en: "Which picture is a cat?" },
    sourceContent: { elements },
  });
  const saved = async () => JSON.parse(await fs.readFile(flaggedFile, "utf8"));
  assert.deepEqual(await verifyPdfDraftSource(directory, ["q1"]), ["q1"]);
  await verifyPdfDraftSource(directory, ["q1"]);
  assert.deepEqual((await saved()).feedback.issues, ["missing-image"]);
  assert.equal((await saved()).feedback.note.match(/p1-image-1 is not in the question/g)?.length, 1);
  // A picture beside a choice's words counts as saved too.
  await writeJson("questions/q1.json", {
    text: { en: "Which picture is a cat?" },
    answer: { choices: { A: "This one ![Figure](asset:cat.png?size=custom&width=40&height=30)" } },
    sourceContent: { elements },
  });
  await verifyPdfDraftSource(directory, ["q1"]);
  await writeQuestion("Which picture is a cat?");
  await fs.writeFile(path.join(directory, "assets/cat.png"), "image from another PDF");
  assert.deepEqual(await verifyPdfDraftSource(directory, ["q1"]), ["q1"]);
  assert.match((await saved()).feedback.note, /picture cat\.png does not match the PDF/);
  await fs.writeFile(path.join(directory, "source.pdf"), "another PDF");
  await assert.rejects(verifyPdfDraftSource(directory, ["q1"]), /differs from the selected PDF/);
});

test("scan figures follow the printed page scale without changing ordinary PDF sizing", () => {
  const crop = { bbox: [63.037, 44.728, 121.467, 63.406] };
  assert.equal(sourceDisplayReference("figure.png", crop, 184.32),
    "asset:figure.png?size=custom&width=251&height=80");
  assert.equal(sourceDisplayReference("figure.png", crop),
    "asset:figure.png?size=custom&width=78&height=25");
  assert.equal(sourceDisplayReference("figure.png", crop, 594),
    sourceDisplayReference("figure.png", crop));
});

test("PDF import solves, explains and translates each question for its grade", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-enrich-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, "questions"));
  const english = "What is 2 × 3 + 4? ![Figure](asset:fig.png?size=custom&width=10&height=10)";
  for (const id of ["q1", "q2"]) await fs.writeFile(path.join(directory, "questions", id + ".json"), JSON.stringify({
    id, text: { en: english, ...(id === "q1" ? { vi: "Tính 2 × 3 + 4. ![Hình](asset:fig.png?size=custom&width=10&height=10)" } : {}) },
    answer: { type: "text_choice", correct: "", choices: { A: "10", B: "12" } }, assets: [],
    feedback: { issues: ["wrong-answer"], note: "Source answer unavailable or uncertain.", updatedAt: new Date().toISOString() },
  }));
  const requests: string[] = [];
  const provider = {
    async generate(request: Parameters<Parameters<typeof normalizePdfQuestions>[2]["generate"]>[0]) {
      // The translation pass runs first; dropping the image makes it fall back to the solve step's translation.
      if (request.payload.task === "translate-pdf-question") return { output: { text: "2 × 3 + 4 bằng bao nhiêu?" } };
      const context = request.payload.context as { question: { id: string }; learners: string; imagePaths: string[] };
      assert.match(context.learners, /grades 1–2/);
      assert.deepEqual(context.imagePaths, [path.join(directory, "assets", "fig.png")]);
      requests.push(context.question.id);
      // q2 first answers with an invalid letter and drops the image from the translation; the retry fixes both.
      const first = context.question.id === "q2" && requests.filter(id => id === "q2").length === 1;
      return { output: {
        correct: first ? "F" : "A", solvable: true, unresolvedReason: "",
        vi: first ? "2 × 3 + 4 bằng bao nhiêu?" : "2 × 3 + 4 bằng bao nhiêu? ![Hình](asset:other.png)\nA. 10\nB. 12",
        explanationEn: "- Multiply first: 2 × 3 = 6.\n- Then add: 6 + 4 = 10.\nThe answer is A",
        explanationVi: "- Nhân trước: 2 × 3 = 6.\n- Rồi cộng: 6 + 4 = 10.",
      } };
    },
  };
  const messages: string[] = [];
  await normalizePdfQuestions(directory, ["q1", "q2"], provider as unknown as Parameters<typeof normalizePdfQuestions>[2], () => false,
    { activity() {}, async update(message: string) { messages.push(message); } } as unknown as Parameters<typeof normalizePdfQuestions>[4],
    undefined, { grade: "1–2" });
  assert.deepEqual(requests.sort(), ["q1", "q2", "q2"]);
  const [q1, q2] = await Promise.all(["q1", "q2"].map(id => fs.readFile(path.join(directory, "questions", id + ".json"), "utf8").then(JSON.parse)));
  assert.equal(q1.text.vi, "Tính 2 × 3 + 4. ![Hình](asset:fig.png?size=custom&width=10&height=10)");
  assert.equal(q2.text.vi, "2 × 3 + 4 bằng bao nhiêu? ![Hình](asset:fig.png?size=custom&width=10&height=10)");
  for (const question of [q1, q2]) {
    assert.equal(question.answer.correct, "A");
    assert.equal(question.explanation.en, "- Multiply first: 2 × 3 = 6.\n- Then add: 6 + 4 = 10.\n\nThe answer is 10 (A).");
    assert.equal(question.explanation.vi, "- Nhân trước: 2 × 3 = 6.\n- Rồi cộng: 6 + 4 = 10.\n\nĐáp án là 10 (A).");
    assert.equal(question.feedback, undefined);
  }
  assert(messages.includes("Solved and translated q2."));
});

test("PDF import keeps questions the AI cannot solve for review", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-unsolved-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, "questions"));
  await fs.writeFile(path.join(directory, "questions", "q1.json"), JSON.stringify({
    id: "q1", text: { en: "Which picture is different?" }, answer: { type: "text_choice", correct: "", choices: { A: "1", B: "2" } }, assets: [],
  }));
  const provider = { async generate() { return { output: { correct: "", solvable: false, unresolvedReason: "The picture is missing",
    vi: "Hình nào khác các hình còn lại?", explanationEn: "", explanationVi: "" } }; } };
  await normalizePdfQuestions(directory, ["q1"], provider as unknown as Parameters<typeof normalizePdfQuestions>[2], () => false,
    { activity() {}, async update() {} } as unknown as Parameters<typeof normalizePdfQuestions>[4]);
  const saved = JSON.parse(await fs.readFile(path.join(directory, "questions", "q1.json"), "utf8"));
  assert.equal(saved.text.vi, "Hình nào khác các hình còn lại?");
  assert.equal(saved.answer.correct, "");
  assert.deepEqual(saved.feedback.issues, ["wrong-answer"]);
  assert.match(saved.feedback.note, /The picture is missing/);
});

test("translations lose appended choices and explanations get the exact answer line", () => {
  assert.equal(stripAppendedChoices("Đường nào dài nhất?\nA. asset:a.png\nB. asset:b.png", "Which path is longest?"), "Đường nào dài nhất?");
  assert.equal(stripAppendedChoices("Câu nào đúng?\nA. Một\nB. Hai", "Which is true?\nA. One\nB. Two"), "Câu nào đúng?\nA. Một\nB. Hai");
  assert.equal(finishExplanation("- 3 + 4 = 7.\n\n**The answer is C**", "C", "en"), "- 3 + 4 = 7.\n\nThe answer is C.");
  assert.equal(finishExplanation("- 3 + 4 = 7.\nVậy đáp án là C", "C", "vi"), "- 3 + 4 = 7.\n\nĐáp án là C.");
  const choices = { A: "asset:a.png", B: "None of these", C: "7", D: "$\\frac{1}{2}$" };
  const last = (line: string, answer: string, language: "en" | "vi") => finishExplanation(`- Step.\n\n${line}`, answer, language, choices).split("\n").at(-1);
  assert.equal(last("Đáp án là C.", "C", "vi"), "Đáp án là 7 (C).");
  assert.equal(last("The answer is A.", "A", "en"), "The answer is picture A.");
  assert.equal(last("Đáp án là A.", "A", "vi"), "Đáp án là hình A.");
  assert.equal(last("**Vậy đáp án là không có đáp án nào đúng (B)**", "B", "vi"), "Đáp án là không có đáp án nào đúng (B).");
  assert.equal(last("The answer is $\\frac{1}{2}$ (D).", "D", "en"), "The answer is $\\frac{1}{2}$ (D).");
  assert.equal(last("The answer is 7 (D).", "D", "en"), "The answer is D.", "another choice's value is not kept");
  assert.equal(learnerDescription({ grade: "3–4" }), "grades 3–4 students (about ages 8–10); write for the youngest of them");
});

test("source element IDs do not count as missing images, and wrapped hyphens still match", () => {
  assert.deepEqual(importFeedbackIssues(["Source transcription needs review: no match (p2-text-1, p2-image-5)."], "A"), ["wrong-question"]);
  assert.deepEqual(importFeedbackIssues(["Figure p1-drawing-2 requires source review."], "A"), ["missing-image", "wrong-question"]);
  assert.equal(pdfTranscriptionMatches("Some are facing backwards.", ["2", "3"], "7. Some are facing back-\nwards.\n(A) 2\n(B) 3", 7), true);
});

test("large PDF requests keep text and image anchors while omitting covered vector paths", () => {
  const paths = Array.from({ length: 12_000 }, (_, index) => ({
    id: `p1-drawing-${index}`, type: "drawing", bbox: [0.012, 1.234, 5.678, 9.012],
  }));
  const text = { id: "p1-text-1", type: "text", text: "1. Which is the same figure?" };
  const image = { id: "p1-figure-a", type: "image", derivedFrom: paths.map(element => element.id) };
  const pages = [{ number: 1, elements: [text, ...paths, image, { id: "p1-drawing-other", type: "drawing" }] }];
  assert.deepEqual(pdfTranscriptionPages(pages)[0].elements.map(element => element.id),
    ["p1-text-1", "p1-figure-a", "p1-drawing-other"]);
  assert.equal(pages[0].elements.length, paths.length + 3);
});

test("transcription check tolerates letters repeated at overlapping text spans", () => {
  const source = ["9. It ta", "akes Jenn", "nifer half", "f an hour?", "(A) 15", "5 minute", "s ", "(B) 30 m", "(", "inutes"].join("\n");
  assert.equal(pdfTranscriptionMatches("It takes Jennifer half an hour?", ["15 minutes", "30 minutes"], source, 9), true);
  assert.equal(pdfTranscriptionMatches("It takes Jennifer half an hour?", ["45 minutes", "30 minutes"], source, 9), false);
  assert.equal(pdfTranscriptionMatches("It takes Jennifer two hours?", ["15 minutes", "30 minutes"], source, 9), false);
});

test("AI text never keeps picture file paths", async () => {
  const { localImageReferences } = await import("../src/features/ai/main/pdf-ai-generation.ts");
  const en = "Look ![Figure](asset:page-003-image-030.png?size=custom&width=40&height=20) here.";
  assert.equal(localImageReferences("Xem ![](/Users/x/.getgo-pdf-import-checkpoints/job/assets/page-003-image-030.png) đây.", en),
    "Xem ![](asset:page-003-image-030.png?size=custom&width=40&height=20) đây.");
  assert.equal(localImageReferences("Xem ![](/tmp/other.png) đây.", en), "Xem  đây.");
  assert.equal(localImageReferences(en, en), en);
});

test("figure markers inside a text choice do not fail the source check", () => {
  const source = "2. What operation signs must replace the  \n   and   so that it holds? \nA. + for \n   and × for \nB. × for and – for ";
  assert.equal(pdfTranscriptionMatches("What operation signs must replace the image:p1-image-2 and image:p1-image-7 so that it holds?",
    ["+ for image:p1-image-4 and × for image:p1-image-8", "× for and – for image:p1-image-9"], source, 2), true);
});

test("a question printed only in Vietnamese is translated into English before it is solved", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-vi-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, "questions"));
  const vietnamese = "Tính 2 × 3 + 4. ![Hình](asset:fig.png?size=custom&width=10&height=10)";
  await fs.writeFile(path.join(directory, "questions", "q1.json"), JSON.stringify({
    id: "q1", text: { en: "", vi: vietnamese }, answer: { type: "input", correct: "" }, assets: [] }));
  const tasks: string[] = [];
  const provider = {
    async generate(request: Parameters<Parameters<typeof normalizePdfQuestions>[2]["generate"]>[0]) {
      tasks.push(String(request.payload.task));
      if (request.payload.task === "translate-pdf-question") {
        assert.equal((request.payload.context as { vietnamese: string }).vietnamese, vietnamese);
        return { output: { text: "Compute 2 × 3 + 4. ![Figure](asset:other.png)" } };
      }
      const question = (request.payload.context as { question: { english: string; printedVietnamese: string; sourceLanguage: string } }).question;
      assert.equal(question.english, "Compute 2 × 3 + 4. ![Figure](asset:fig.png?size=custom&width=10&height=10)");
      assert.equal(question.printedVietnamese, vietnamese);
      assert.equal(question.sourceLanguage, "vi");
      return { output: { correct: "10", solvable: true, unresolvedReason: "", vi: "",
        explanationEn: "- 2 × 3 = 6.\n- 6 + 4 = 10.", explanationVi: "- 2 × 3 = 6.\n- 6 + 4 = 10." } };
    },
  };
  await normalizePdfQuestions(directory, ["q1"], provider as unknown as Parameters<typeof normalizePdfQuestions>[2], () => false,
    { activity() {}, async update() {} } as unknown as Parameters<typeof normalizePdfQuestions>[4], undefined, { grade: "5" });
  assert.deepEqual(tasks, ["translate-pdf-question", "solve-and-translate-pdf-question"]);
  const q1 = JSON.parse(await fs.readFile(path.join(directory, "questions", "q1.json"), "utf8"));
  assert.equal(q1.text.vi, vietnamese);
  assert.equal(q1.answer.correct, "10");
  assert.equal(q1.explanation.vi, "- 2 × 3 = 6.\n- 6 + 4 = 10.\n\nĐáp án là 10.");
});

test("PDF import keeps English options and saves their Vietnamese text separately", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-choices-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, "questions"));
  const file = path.join(directory, "questions", "q1.json");
  const choices = { A: "3 red apples", B: "4", C: "None of the above" };
  const run = async (value: string, englishChoices = false) => {
    await fs.writeFile(file, JSON.stringify({ id: "q1", text: { en: "What is left?" }, answer: { type: "text_choice", correct: "", choices }, assets: [] }));
    const provider = { async generate(request: Parameters<Parameters<typeof normalizePdfQuestions>[2]["generate"]>[0]) {
      const { optionsToTranslate } = (request.payload.context as { question: { optionsToTranslate?: string[] } }).question;
      assert.deepEqual(optionsToTranslate, englishChoices ? undefined : ["A"]);
      return { output: { correct: "A", solvable: true, unresolvedReason: "", vi: "Còn lại gì?", choicesVi: optionsToTranslate ? [{ key: "A", value }] : [],
        explanationEn: "Count 3 red apples.", explanationVi: "Đếm được 3 quả táo đỏ." } };
    } };
    await normalizePdfQuestions(directory, ["q1"], provider as unknown as Parameters<typeof normalizePdfQuestions>[2], () => false,
      { activity() {}, async update() {} } as unknown as Parameters<typeof normalizePdfQuestions>[4], undefined, { grade: "2", englishChoices });
    const answer = JSON.parse(await fs.readFile(file, "utf8")).answer;
    assert.deepEqual(answer.choices, choices);
    return answer.choices_vn;
  };
  assert.deepEqual(await run("3 quả táo đỏ"), { A: "3 quả táo đỏ", C: "Không có đáp án nào đúng" });
  assert.equal(await run("4 quả táo đỏ"), undefined);
  assert.equal(await run("3 quả táo đỏ", true), undefined);
});

test("an import reports skipped question numbers and pages it could not read", () => {
  const scan = { number: 1, elements: [{ id: "p1-scan", type: "image", role: "scanned-page" }] };
  const unread = { number: 2, elements: [{ id: "p2-drawing-1", type: "drawing" }] };
  assert.equal(pdfImportGapWarning(["q1", "q2", "q2-duplicate-2", "q3", "context-1"], [scan], new Set()), "");
  assert.equal(pdfImportGapWarning(["q6", "q8"], [scan, unread], new Set()),
    "Missing questions: Q1, Q2, Q3, Q4, Q5, Q7. No text could be read on PDF page(s) 2.");
  assert.equal(pdfImportGapWarning(["q1"], [unread], new Set(["p2-drawing-1"])), "");
});

test("PDF import never ends an explanation on an answer its working does not reach", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-conflict-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, "questions"));
  const replies: Record<string, string[]> = { q1: ["39", "39"], q2: ["39", "40"], q3: ["39", "27"], q4: ["27 cm"] };
  const ids = Object.keys(replies);
  for (const id of ids) await fs.writeFile(path.join(directory, "questions", id + ".json"), JSON.stringify({
    id, text: { en: "How many rectangles?", vi: "Có bao nhiêu hình chữ nhật?" }, answer: { type: "input", correct: "27" }, assets: [],
  }));
  const official: Record<string, unknown[]> = {};
  const provider = { async generate(request: { payload: { context: { question: { id: string; officialAnswer?: string } } } }) {
    const { id, officialAnswer } = request.payload.context.question;
    const correct = replies[id][(official[id] ??= []).push(officialAnswer) - 1];
    const value = correct.replace(" cm", "");
    return { output: { correct, solvable: true, unresolvedReason: "", vi: "",
      explanationEn: `- Altogether ${value}.\n\nThe answer is 27.`, explanationVi: `- Tổng cộng ${value}.\n\nĐáp án là 27.` } };
  } };
  await normalizePdfQuestions(directory, ids, provider as unknown as Parameters<typeof normalizePdfQuestions>[2], () => false,
    { activity() {}, async update() {} } as unknown as Parameters<typeof normalizePdfQuestions>[4]);
  const [q1, q2, q3, q4] = await Promise.all(ids.map(id =>
    fs.readFile(path.join(directory, "questions", id + ".json"), "utf8").then(JSON.parse)));
  // Two solutions agree against the source: their answer is saved and flagged. The second never saw the source answer.
  assert.deepEqual(official.q1, ["27", undefined]);
  assert.equal(q1.answer.correct, "39");
  assert.equal(q1.explanation.vi, "- Tổng cộng 39.\n\nĐáp án là 39.");
  assert.deepEqual(q1.feedback.issues, ["wrong-answer"]);
  assert.match(q1.feedback.note, /source gives 27.*gave 39/);
  // Two different solutions: the source answer stays, without an explanation that contradicts it.
  assert.equal(q2.answer.correct, "27");
  assert.equal(q2.explanation, undefined);
  assert.deepEqual(q2.feedback.issues, ["wrong-answer"]);
  assert.match(q2.feedback.note, /39, then 40/);
  // The second solution confirms the source.
  assert.equal(q3.answer.correct, "27");
  assert.equal(q3.explanation.en, "- Altogether 27.\n\nThe answer is 27.");
  assert.deepEqual(q3.feedback.issues, ["wrong-answer"]);
  // A unit is not a disagreement.
  assert.equal(official.q4.length, 1);
  assert.equal(q4.answer.correct, "27");
  assert.equal(q4.feedback, undefined);
});

test("the import result names what is missing or failed", () => {
  const refused = { note: "Invalid scan figure mapping for body; the draft was saved without that crop." };
  const text = { en: "How many?" };
  assert.equal(pdfImportProblems([
    { id: "q1", text, answer: { choices: { A: "7", B: "8" }, correct: "A" } },
    { id: "q2", text, feedback: refused, answer: { choices: { A: "7", B: "8" }, correct: "" } },
    { id: "q3", text, feedback: refused, assets: ["asset:recovered.png"], answer: { correct: "3" } },
    { id: "q4", text, answer: { choices: { A: "asset:a.png", B: "" }, correct: "A" } },
    { id: "c1", kind: "context", answer: {} },
  ]), "Pictures or choices missing: Q2, Q4. No answer: Q2.");
});

test("two exams in one PDF keep their own pictures for the same question number", () => {
  const row = (page: number) => ({ number: 4, choices: [], elementIds: [`scan-page-${page}`], scanFigures: [{ page, bbox: [10, 20, 30, 40], choice: "" }] });
  const regions = collectValidScanRegions([row(1), row(6)], [{ id: "scan-page-1", page: 1 }, { id: "scan-page-6", page: 6 }], () => false, new WeakMap());
  assert.deepEqual(regions.map(region => [region.key, region.page]), [["row0-q4-scan-0", 1], ["row1-q4-scan-0", 6]]);
});
