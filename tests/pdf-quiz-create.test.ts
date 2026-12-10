import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  assert.match(importer, /Apply the getgo-pdf-quiz-import skill/);
  assert.doesNotMatch(importer, /throw new Error\(`Q\$\{row\.number\}: invalid scan figure mapping/);
  assert.doesNotMatch(importer, /throw new Error\(`\$\{questionId\}: incomplete scan question/);
  assert.match(importer, /files are being retained for manual repair/);
  assert.match(importer, /feedback: \{ issues: feedbackIssues/);
});
