import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { groupQuestionsByExam } from "../src/features/topics/domain/quiz-exam-split.js";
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

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quiz-exam-split-"));
  const quiz = path.join(root, "content-v3", "GROUP", "topic-a", "quizzes", "paper");
  await fs.mkdir(path.join(quiz, "questions"), { recursive: true });
  await fs.mkdir(path.join(quiz, "assets"));
  await fs.mkdir(path.join(quiz, "source-extract"));
  await fs.writeFile(path.join(quiz, "manifest.json"), JSON.stringify({ schemaVersion: 1, type: "quiz",
    fields: { schemaVersion: 2, id: "paper", topicId: "topic-a", type: "competition-paper", title: "Paper", order: 0 }, configuration: {} }));
  await fs.writeFile(path.join(quiz, "source.pdf"), "%PDF-1.4");
  await fs.writeFile(path.join(quiz, "assets", "page-002-image-001.png"), "png");
  await fs.writeFile(path.join(quiz, "source-extract", "question-map.json"), JSON.stringify({ schemaVersion: 1,
    questions: [{ questionId: "q1", elementIds: ["p1-text-1"] }, { questionId: "q1-duplicate-2", elementIds: ["p2-text-1"] }] }));
  const question = (id: string, page: number, order: number, extra: Record<string, unknown> = {}) =>
    fs.writeFile(path.join(quiz, "questions", `${id}.json`), JSON.stringify({ schemaVersion: 2, id, order, type: "competition-question",
      sourceContent: { pages: [page], elements: [{ id: `p${page}-text-${order}`, page, bbox: [0, order * 10, 1, 1] }] }, ...extra }));
  await question("q1", 1, 0);
  await question("q2", 1, 2);
  await question("q1-duplicate-2", 2, 1, { assets: ["asset:page-002-image-001.png"],
    feedback: { issues: [], note: "Duplicate source number 1; saved as q1-duplicate-2." } });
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
  await assert.rejects(fs.access(quiz));
  const second = path.join(path.dirname(quiz), "paper-de-2");
  assert.deepEqual((await fs.readdir(path.join(second, "questions"))).sort(), ["q1.json", "q2.json"]);
  const q1 = JSON.parse(await fs.readFile(path.join(second, "questions", "q1.json"), "utf8"));
  assert.equal(q1.id, "q1");
  assert.equal(q1.order, 0);
  assert.equal(q1.feedback, undefined);
  assert.deepEqual(await fs.readdir(path.join(second, "assets")), ["page-002-image-001.png"]);
  await assert.rejects(fs.access(path.join(path.dirname(quiz), "paper-de-1", "assets")));
  const map = JSON.parse(await fs.readFile(path.join(second, "source-extract", "question-map.json"), "utf8"));
  assert.deepEqual(map.questions.map((entry: { questionId: string }) => entry.questionId), ["q1"]);
  const fields = JSON.parse(await fs.readFile(path.join(second, "manifest.json"), "utf8")).fields;
  assert.deepEqual([fields.id, fields.title, fields.order], ["paper-de-2", "Paper – Đề 2", 1]);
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
