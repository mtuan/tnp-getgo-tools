import assert from "node:assert/strict";
import { promises as fs, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import { createV3QuizFromPdf } from "../src/features/ai/main/pdf-quiz-create.js";
import { folderManifest } from "../src/features/topics/domain/content-v3-folder-manifest.js";
import test from "node:test";
import { isPdfQuizCreateRoute, parsePdfQuizCreateInput } from "../src/features/ai/domain/pdf-quiz-create-input.js";

const valid = {
  sourcePdfPath: "/tmp/benjamin-2026.pdf",
  quizId: "benjamin-2026",
  title: "Benjamin 2026",
  description: "Competition paper",
  year: "2026",
  grade: "5–6",
  round: "main",
  supportedLanguages: ["en", "vi"],
};

test("PDF quiz creation normalizes safe metadata", () => {
  assert.deepEqual(parsePdfQuizCreateInput({ ...valid, title: " Benjamin 2026 " }), {
    ...valid,
    title: "Benjamin 2026",
  });
});

test("PDF quiz creation rejects invalid files, IDs, and languages", () => {
  assert.throws(() => parsePdfQuizCreateInput({ ...valid, sourcePdfPath: "paper.docx" }), /valid PDF/i);
  assert.throws(() => parsePdfQuizCreateInput({ ...valid, quizId: "2026 Benjamin" }), /Quiz ID/);
  assert.deepEqual(parsePdfQuizCreateInput({ sourcePdfPath: "/tmp/2026 Benjamin.pdf" }), {
    sourcePdfPath: "/tmp/2026 Benjamin.pdf", quizId: "quiz-2026-benjamin", title: "2026 Benjamin",
    description: "", year: "2026", grade: "", round: "main", supportedLanguages: ["en", "vi"],
  });
});

test("PDF quiz creation preserves a validated bundle page selection", () => {
  const parsed = parsePdfQuizCreateInput({ ...valid, sourcePages: [4, 2, 3], sourceBundleSha256: "a".repeat(64) });
  assert.deepEqual(parsed.sourcePages, [2, 3, 4]);
  assert.equal(parsed.sourceBundleSha256, "a".repeat(64));
  assert.throws(() => parsePdfQuizCreateInput({ ...valid, sourcePages: [2, 2] }), /unique positive integers/i);
});

test("PDF quiz creation accepts existing uppercase and nested V3 topic routes", () => {
  assert.equal(isPdfQuizCreateRoute("/v2/topics/content-v3/IKMC/quizzes/benjamin-2026"), true);
  assert.equal(isPdfQuizCreateRoute("/v2/topics/content-v3/Competitions/IKMC/quizzes/benjamin-2026"), true);
  assert.equal(isPdfQuizCreateRoute("/v2/topics/content-v3/Math%20Contests/IKMC/quizzes/benjamin-2026"), true);
  assert.equal(isPdfQuizCreateRoute("/v2/topics/content-v3/../quizzes/benjamin-2026"), false);
  assert.equal(isPdfQuizCreateRoute("/v2/topics/content-v3/IKMC/quizzes/Benjamin-2026"), false);
});

test("V3 topic creation uses the shared form and existing PDF import pipeline", () => {
  const dialog = readFileSync(new URL("../src/features/topics/components/PdfQuizCreateDialog.tsx", import.meta.url), "utf8");
  const quizManager = readFileSync(new URL("../src/features/topics/pages/QuizManager.tsx", import.meta.url), "utf8");
  const manager = readFileSync(new URL("../src/features/topics/pages/quiz-manager/ManagerPage.tsx", import.meta.url), "utf8");
  const job = readFileSync(new URL("../src/features/ai/main/dynamic-question-ai-jobs.ts", import.meta.url), "utf8");
  const importer = readFileSync(new URL("../src/features/ai/main/pdf-quiz-reimport.ts", import.meta.url), "utf8");
  assert.match(dialog, /<ui\.Form /);
  assert.match(dialog, /type: "file"/);
  assert.match(dialog, /resolveDroppedFilePath/);
  assert.match(manager, /operation: "pdf-create"/);
  assert.match(quizManager, /return renderManagerPage\(\{[\s\S]*?contestRoute,/);
  assert.match(job, /createV3QuizFromPdf/);
  assert.match(importer, /Apply the GetGo AI import rules/);
  assert.doesNotMatch(importer, /throw new Error\(`Q\$\{row\.number\}: invalid scan figure mapping/);
  assert.doesNotMatch(importer, /throw new Error\(`\$\{questionId\}: incomplete scan question/);
  assert.match(importer, /files are being retained for manual repair/);
  assert.match(importer, /feedback: \{ issues: feedbackIssues/);
});

test("importing the same saved PDF backfills an unreviewed question and preserves reviewed content", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-backfill-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const topic = { schemaVersion: 2, id: "math", type: "competition", title: "Math", subject: "mathematics" };
  const topicDir = path.join(root, "content-v3", "Contests", "math");
  const directory = path.join(topicDir, "quizzes", valid.quizId);
  const questions = path.join(directory, "questions");
  await fs.mkdir(questions, { recursive: true });
  await fs.writeFile(path.join(topicDir, "manifest.json"), JSON.stringify(folderManifest("topic", topic)));
  await fs.writeFile(path.join(directory, "manifest.json"), JSON.stringify(folderManifest("quiz", {
    ...valid, id: valid.quizId, schemaVersion: 2, type: "competition-paper", topicId: topic.id,
  })));
  const pdf = path.join(directory, "source.pdf");
  const different = path.join(root, "different.pdf");
  await fs.writeFile(pdf, "%PDF- same source");
  await fs.writeFile(different, "%PDF- different source");
  const english = "What is 2 + 3?";
  const question = {
    id: "q1", schemaVersion: 2, order: 0, type: "competition-question", status: "draft",
    text: { en: english }, assets: [], answer: { type: "text_choice", choices: { A: "5", B: "6" }, correct: "" },
  };
  const reviewed = JSON.stringify({ ...question, id: "q2", order: 1, status: "reviewed" });
  await fs.writeFile(path.join(questions, "q1.json"), JSON.stringify(question));
  await fs.writeFile(path.join(questions, "q2.json"), reviewed);
  let calls = 0;
  const provider = {
    cancel() {},
    async generate(request) {
      calls++;
      // Translation runs before solving.
      if (request.payload.task === "translate-pdf-question") return { output: { text: "2 + 3 bằng bao nhiêu?" } };
      return { output: { correct: "A", solvable: true, unresolvedReason: "", vi: "2 + 3 bằng bao nhiêu?",
        explanationEn: "- Add to obtain 2 + 3 = 5.\n\nThe answer is A.",
        explanationVi: "- Cộng hai số, ta được 2 + 3 = 5.\n\nĐáp án là A." } };
    },
  } as CliAiProvider;
  const noop = async () => {};
  const progress = { previouslyCompleted: () => false, activity() {}, start: noop, reuse: noop, update: noop, done: noop, stop() {} };
  const run = (sourcePdfPath: string) => createV3QuizFromPdf(root, topic.id, { ...valid, sourcePdfPath }, "job-one", provider, () => false, progress);
  await assert.rejects(run(different), /different or missing source PDF/);
  assert.equal(calls, 0);
  assert.deepEqual(await run(pdf), {
    route: "/v2/topics/content-v3/Contests/math/quizzes/benjamin-2026?tab=static", changed: 1, unresolved: 0,
  });
  const updated = JSON.parse(await fs.readFile(path.join(questions, "q1.json"), "utf8"));
  assert.equal(updated.text.vi, "2 + 3 bằng bao nhiêu?");
  assert.equal(updated.answer.correct, "A");
  assert.equal(updated.staticReviewHistory[0].before.answer.correct, "");
  assert.equal(await fs.readFile(path.join(questions, "q2.json"), "utf8"), reviewed);
  const [backup] = await fs.readdir(path.join(root, ".repair-backups"));
  assert.equal(await fs.readFile(path.join(root, ".repair-backups", backup, "q1.json"), "utf8"), JSON.stringify(question));
  assert.equal(calls, 2, "one translation, then one solve");
  await run(pdf);
  assert.equal(calls, 2, "a retry does not call AI for complete or reviewed questions");
});
