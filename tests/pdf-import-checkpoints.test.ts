import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { DynamicQuestionAiJob } from "../src/shared/domain/models";
import { checkpointSourceMatches, copyVerifiedSourceExtraction, pdfImportCheckpoint } from "../src/features/ai/main/pdf-import-checkpoints";
import { trackPdfImport } from "../src/features/ai/main/pdf-import-progress";

test("PDF import checkpoints retain completed stages until the draft is saved", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-checkpoint-"));
  const root = path.join(parent, "repository");
  await fs.mkdir(root);
  const checkpoint = pdfImportCheckpoint(root, "job-1");
  await checkpoint.reset();
  await checkpoint.mark("extract");
  assert.equal(await checkpoint.completed("extract"), true);
  assert.equal(await checkpoint.completed("assemble"), false);
  await checkpoint.discard();
  assert.equal(await checkpoint.completed("extract"), false);
});

test("a retry can seed its extract checkpoint from a verified retained source extraction", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-source-"));
  const pdf = Buffer.from("%PDF-checkpoint");
  await fs.writeFile(path.join(directory, "source.pdf"), pdf);
  await fs.mkdir(path.join(directory, "source-extract"));
  await fs.writeFile(path.join(directory, "source-extract", "document.json"), JSON.stringify({
    source: { sha256: createHash("sha256").update(pdf).digest("hex") }, pages: [],
  }));
  const target = path.join(directory, "copied-extract");
  assert.equal(await copyVerifiedSourceExtraction(path.join(directory, "source.pdf"), target), true);
  assert.equal(JSON.parse(await fs.readFile(path.join(target, "document.json"), "utf8")).pages.length, 0);
});

test("a retained checkpoint is reused only while its staged PDF still matches the source", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-pdf-source-match-"));
  const source = path.join(parent, "source.pdf");
  const staged = path.join(parent, "staged.pdf");
  await fs.writeFile(source, "%PDF-original");
  await fs.writeFile(staged, "%PDF-original");
  assert.equal(await checkpointSourceMatches(source, staged), true);
  await fs.writeFile(staged, "%PDF-changed");
  assert.equal(await checkpointSourceMatches(source, staged), false);
});

test("PDF progress remembers completed stages when the same job is retried", () => {
  const job = {
    id: "job-1", operation: "pdf-create", status: "running", createdAt: new Date().toISOString(),
    input: { operation: "pdf-create", route: "/v2/topics/content-v3/topic/quizzes/quiz", question: { question_no: "" }, context: {}, instructions: "" },
    steps: [{ id: "extract", label: "Extract", status: "completed", details: [] }, { id: "assemble", label: "Assemble", status: "failed", details: [] }],
  } as DynamicQuestionAiJob;
  const progress = trackPdfImport(job, async () => undefined);
  assert.equal(progress.previouslyCompleted("extract"), true);
  assert.equal(progress.previouslyCompleted("assemble"), false);
  assert.deepEqual(job.steps?.map(step => step.status), ["pending", "pending", "pending", "pending"]);
});
