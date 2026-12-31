import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { examHeadingNumber, groupQuestionsByExam } from "../src/features/topics/domain/quiz-exam-split.js";
import { planQuizExamSplit, splitQuizByExam } from "../src/features/topics/main/quiz-exam-split.js";

test("exams start where the printed numbering restarts, in source order", () => {
  const groups = groupQuestionsByExam([
    { id: "q2-duplicate-2", number: 2, page: 2, top: 300, order: 3 },
    { id: "q1", number: 1, page: 1, top: 100, order: 0 },
    { id: "q1-duplicate-2", number: 1, page: 1, top: 500, order: 2 },
    { id: "q2", number: 2, page: 1, top: 200, order: 1 },
    { id: "q3", number: 3, page: 2, top: 400, order: 4 },
  ]);
  assert.deepEqual(groups.map(group => group.map(question => question.id)),
    [["q1", "q2"], ["q1-duplicate-2", "q2-duplicate-2", "q3"]]);
});

test("a restart that opens a new section stays in the same exam", () => {
  const question = (id: string, number: number, page: number, top: number, category: string) => ({ id, number, page, top, order: 0, category });
  const groups = groupQuestionsByExam([
    question("a1", 1, 1, 100, "PHẦN I"), question("a2", 2, 1, 200, "PHẦN I"),
    question("a3", 1, 1, 300, "PHẦN II"), question("a4", 2, 2, 100, "PHẦN II"),
    question("b1", 1, 3, 100, "PHẦN I"), question("b2", 1, 3, 200, "PHẦN II"),
  ]);
  assert.deepEqual(groups.map(group => group.map(item => item.id)), [["a1", "a2", "a3", "a4"], ["b1", "b2"]]);
});

test("the exam the import assigned wins over headings and numbering", () => {
  const question = (id: string, number: number, page: number, exam?: number) => ({ id, number, page, top: 0, order: 0, exam });
  // Continuous numbering across exams (1–3 then 4–5) and a placeholder without an exam that follows its exam.
  const groups = groupQuestionsByExam([question("a", 1, 1, 1), question("b", 2, 1, 1), question("c", 3, 2), question("d", 4, 2, 2), question("e", 5, 3, 2)],
    [{ number: 1, page: 1, top: 0 }, { number: 2, page: 3, top: 0 }]);
  assert.deepEqual(groups.map(group => group.map(item => item.id)), [["a", "b", "c"], ["d", "e"]]);
});

test("numbered exam headings mark where each exam starts", () => {
  assert.equal(examHeadingNumber("ĐỀÔN TẬP KIỂM TRA CUỐI HỌC KÌ I – ĐỀSỐ1"), 1);
  assert.equal(examHeadingNumber("Đề số 12"), 12);
  assert.equal(examHeadingNumber("ĐỀ KHẢO SÁT HỌC SINH GIỎI"), undefined);
  const question = (id: string, number: number, page: number, top: number) => ({ id, number, page, top, order: 0 });
  const groups = groupQuestionsByExam([question("x1", 1, 1, 100), question("x2", 1, 2, 50), question("y1", 1, 2, 300), question("y2", 2, 3, 10)],
    [{ number: 1, page: 1, top: 20 }, { number: 2, page: 2, top: 200 }, { number: 2, page: 2, top: 210 }]);
  assert.deepEqual(groups.map(group => group.map(item => item.id)), [["x1", "x2"], ["y1", "y2"]]);
});

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quiz-exam-split-"));
  const quiz = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper");
  await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
  await fs.mkdir(path.join(quiz, "assets"));
  await fs.mkdir(path.join(quiz, "source-extract"));
  await fs.writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz",
    fields: { schemaVersion: 2, id: "paper", topicId: "topic-a", type: "competition-paper", title: "Paper", order: 0 }, configuration: {} }));
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 100]);
  pdf.addPage([300, 100]);
  await fs.writeFile(path.join(quiz, "source.pdf"), await pdf.save());
  await fs.mkdir(path.join(quiz, "source-extract", "assets"));
  await fs.writeFile(path.join(quiz, "source-extract", "assets", "page-001-image-001.png"), "1");
  await fs.writeFile(path.join(quiz, "source-extract", "assets", "page-002-image-001.png"), "2");
  await fs.writeFile(path.join(quiz, "source-extract", "document.json"), JSON.stringify({ schemaVersion: 1,
    source: { filename: "source.pdf", sha256: "x" }, summary: { pages: 2, text: 2, image: 2 },
    pages: [1, 2].map(number => ({ number, elements: [
      { id: `p${number}-text-1`, type: "text", page: number, bbox: [0, 0, 1, 1] },
      { id: `p${number}-image-1`, type: "image", page: number, asset: `assets/page-00${number}-image-001.png` },
    ] })) }));
  await fs.writeFile(path.join(quiz, "assets", "page-002-image-001.png"), "png");
  await fs.writeFile(path.join(quiz, "source-extract", "question-map.json"), JSON.stringify({ schemaVersion: 1,
    questions: [{ questionId: "q1", elementIds: ["p1-text-1"] }, { questionId: "q1-duplicate-2", elementIds: ["p2-text-1"] }] }));
  const question = (id: string, page: number, order: number, extra: Record<string, unknown> = {}) =>
    fs.writeFile(path.join(quiz, "questions", `${id}.json`), JSON.stringify({ schemaVersion: 2, id, order, type: "competition-question",
      sourceContent: { pages: [page], elements: [{ id: `p${page}-text-${order}`, page, bbox: [0, order * 10, 1, 1] }] }, ...extra }));
  await question("q1", 1, 0);
  await question("q2", 1, 2);
  await question("q1-duplicate-2", 2, 1, { assets: ["asset:page-002-image-001.png"],
    feedback: { issues: ["wrong-question"], note: "Duplicate source number 1; saved as q1-duplicate-2." } });
  await question("q2-duplicate-2", 2, 3);
  return { root, quiz, manifest: path.join(quiz, "manifest.json") };
}

test("a multi-exam quiz splits into one quiz per exam and the original is removed", async () => {
  const { root, quiz, manifest } = await fixture();
  const plan = await planQuizExamSplit(root, manifest);
  assert.deepEqual(plan.exams.map(exam => [exam.quizId, exam.pages, exam.questionIds]), [
    ["paper-de-1", [1], ["q1", "q2"]],
    ["paper-de-2", [2], ["q1-duplicate-2", "q2-duplicate-2"]],
  ]);
  const result = await splitQuizByExam(root, manifest);
  assert.deepEqual(result.quizzes.map(item => [item.quizId, item.questionCount]), [["paper-de-1", 2], ["paper-de-2", 2]]);
  // The folder replaced the quiz: same place and name, but now a topic holding the exams.
  await assert.rejects(fs.access(path.join(quiz, "questions")));
  // The folder sits beside the topic's single quizzes.
  const folder = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper");
  assert.equal(result.folderId, "paper");
  const folderManifest = JSON.parse(await fs.readFile(path.join(folder, "manifest.json"), "utf8"));
  assert.deepEqual([folderManifest.type, folderManifest.fields.id, folderManifest.fields.title.vi], ["topic", "paper", "Paper"]);
  const second = path.join(folder, "paper-de-2");
  assert.deepEqual((await fs.readdir(path.join(second, "questions"))).sort(), ["q1.json", "q2.json"]);
  const q1 = JSON.parse(await fs.readFile(path.join(second, "questions", "q1.json"), "utf8"));
  assert.equal(q1.id, "q1");
  assert.equal(q1.order, 0);
  assert.equal(q1.feedback, undefined);
  assert.deepEqual(await fs.readdir(path.join(second, "assets")), ["page-002-image-001.png"]);
  await assert.rejects(fs.access(path.join(folder, "paper-de-1", "assets")));
  const map = JSON.parse(await fs.readFile(path.join(second, "source-extract", "question-map.json"), "utf8"));
  assert.deepEqual(map.questions.map((entry: { questionId: string }) => entry.questionId), ["q1"]);
  assert.deepEqual(map.questions[0].elementIds, ["p1-text-1"]);
  assert.equal((await PDFDocument.load(await fs.readFile(path.join(second, "source.pdf")))).getPage(0).getWidth(), 300);
  const document = JSON.parse(await fs.readFile(path.join(second, "source-extract", "document.json"), "utf8"));
  assert.deepEqual(document.pages.map((page: { number: number }) => page.number), [1]);
  assert.deepEqual(document.pages[0].elements.map((element: { id: string }) => element.id), ["p1-text-1", "p1-image-1"]);
  assert.deepEqual(document.summary, { pages: 1, text: 1, image: 1 });
  assert.deepEqual(await fs.readdir(path.join(second, "source-extract", "assets")), ["page-001-image-001.png"]);
  assert.equal(await fs.readFile(path.join(second, "source-extract", "assets", "page-001-image-001.png"), "utf8"), "2");
  assert.deepEqual(q1.sourceContent.pages, [1]);
  assert.equal(q1.sourceContent.elements[0].id, "p1-text-1");
  const bundle = JSON.parse(await fs.readFile(path.join(second, "source-bundle.json"), "utf8"));
  assert.deepEqual(bundle.originalPages, [2]);
  const fields = JSON.parse(await fs.readFile(path.join(second, "manifest.json"), "utf8")).fields;
  assert.deepEqual([fields.id, fields.topicId, fields.title, fields.order], ["paper-de-2", "paper", "Đề 2", 1]);
  await fs.rm(root, { recursive: true, force: true });
});

test("each exam keeps the contexts its questions use, before the first of them", async () => {
  const { root, quiz, manifest } = await fixture();
  const link = async (id: string, contextRef: string) => {
    const file = path.join(quiz, "questions", `${id}.json`);
    await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await fs.readFile(file, "utf8")), contextRef }));
  };
  await fs.writeFile(path.join(quiz, "assets", "page-002-context-abc.png"), "crop");
  // q2 of exam 2 uses the second context, printed right after the first one, before question 1.
  for (const [id, order, assets] of [["ctx-one", -0.5, []], ["ctx-two", 0.5, ["asset:page-002-context-abc.png"]], ["ctx-three", 0.75, []]] as const)
    await fs.writeFile(path.join(quiz, "questions", `${id}.json`), JSON.stringify({ schemaVersion: 2, id, order, kind: "context", type: "competition-question", assets }));
  await link("q2", "ctx-one");
  await link("q1-duplicate-2", "ctx-two");
  await link("q2-duplicate-2", "ctx-three");
  await splitQuizByExam(root, manifest);
  const read = async (exam: number, id: string) => JSON.parse(await fs.readFile(path.join(quiz, `paper-de-${exam}`, "questions", `${id}.json`), "utf8"));
  assert.deepEqual((await fs.readdir(path.join(quiz, "paper-de-1", "questions"))).sort(), ["ctx-one.json", "q1.json", "q2.json"]);
  assert.deepEqual((await fs.readdir(path.join(quiz, "paper-de-2", "questions"))).sort(), ["ctx-three.json", "ctx-two.json", "q1.json", "q2.json"]);
  assert.deepEqual([(await read(1, "ctx-one")).order, (await read(2, "ctx-two")).order, (await read(2, "ctx-three")).order], [-0.5, -0.5, -0.25]);
  assert.equal((await read(2, "q1")).contextRef, "ctx-two");
  assert.ok((await fs.readdir(path.join(quiz, "paper-de-2", "assets"))).includes("page-002-context-abc.png"));
  await fs.rm(root, { recursive: true, force: true });
});

test("a quiz without repeated numbers is not split", async () => {
  const { root, quiz, manifest } = await fixture();
  for (const id of ["q1-duplicate-2", "q2-duplicate-2"]) await fs.rm(path.join(quiz, "questions", `${id}.json`));
  const plan = await planQuizExamSplit(root, manifest);
  assert.equal(plan.exams.length, 0);
  await assert.rejects(splitQuizByExam(root, manifest));
  await fs.rm(root, { recursive: true, force: true });
});
