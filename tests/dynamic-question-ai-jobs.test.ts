import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("dynamic-question AI work is queued and only returned as an editor draft", () => {
  const editor = source("../src/features/quiz-editor/components/DynamicQuestionAi.tsx");
  const manager = source("../src/features/ai/main/dynamic-question-ai-jobs.ts");
  const jobs = source("../src/features/jobs/main/background-jobs-ipc.ts");
  const page = source("../src/features/v2/pages/V2JobsPage.tsx");

  assert.match(editor, /startDynamicQuestionAiJob\(\{/);
  assert.match(editor, /getDynamicQuestionAiJobs\(\)/);
  assert.match(editor, /getDynamicQuestionAiJob\(jobId\)/);
  assert.match(editor, /job\.input\.route === url\.pathname/);
  assert.match(editor, /job\.draftStatus === "pending"/);
  assert.match(editor, /onApply\(/);
  assert.doesNotMatch(manager, /saveQuestion|writeQuestion|updateQuestion/);
  assert.match(manager, /dynamic-question-ai-jobs\.json/);
  assert.match(manager, /job\.draftStatus = "pending"/);
  assert.match(manager, /resolveDraft\(id: string, resolution: "saved" \| "discarded"\)/);
  assert.match(manager, /job\.draftStatus === "pending"/);
  assert.match(manager, /input\.operation !== "fix"[\s\S]*result as DynamicQuestionFixResult/);
  assert.match(manager, /const candidateDynamic = job\.result[\s\S]*validationDynamicSource/);
  assert.match(manager, /staticQuestionChanges[\s\S]*validateStaticQuestionChanges/);
  assert.match(manager, /previewQuestion = applyStaticQuestionChanges[\s\S]*record: \{[\s\S]*\.\.\.previewQuestion/);
  assert.match(manager, /if \(candidateDynamic\)[\s\S]*this\.validatePreview/);
  assert.match(jobs, /aiJob=\$\{encodeURIComponent\(completedJobId\)\}/);
  assert.match(jobs, /questionJobRoute\(job\.input\.route, job\.status === "completed" \|\| job\.rejected \? job\.id : undefined\)/);
  assert.match(page, /copy\.viewResult/);
  assert.match(page, /onNavigate\(job\.route!\)/);
});

test("retry keeps the same dynamic job identity and schedules it again", () => {
  const manager = source("../src/features/ai/main/dynamic-question-ai-jobs.ts");
  const retry = manager.slice(manager.indexOf("async retry(id: string)"), manager.indexOf("async retryMigrationTask"));
  assert.match(retry, /job\.status = "queued"/);
  assert.doesNotMatch(retry, /job\.steps = pdfImportSteps\(\)/);
  assert.match(retry, /await this\.persist\(\)/);
  assert.match(retry, /this\.schedule\(\)/);
  assert.doesNotMatch(retry, /this\.start\(/);
});

test("fast AI generation requires authored fixed and catch-all choice semantics", () => {
  const localAi = source("../src/features/ai/main/local-ai.ts");
  const unattendedV3 = source("../src/features/ai/main/content-v3-dynamic.ts");
  assert.match(localAi, /always use QB\.answer\.fixedChoice/);
  assert.match(localAi, /otherChoice: originalText/);
  assert.match(localAi, /Never rely on otherChoiceKey inference/);
  assert.match(localAi, /Keep image questions fixed only when no additional manual administrator request is present/);
  assert.match(localAi, /follow it for the image question/);
  assert.match(unattendedV3, /unattended conversion with no human authorization to reinterpret artwork/);
  assert.match(unattendedV3, /Preserve each locale's exact number presentation/);
  assert.match(unattendedV3, /QB\.en\/vi\.ordinal\(value, true\)/);
  assert.match(unattendedV3, /for every question containing any image_datas, return a fixed template with no randomized parameters/);
  assert.doesNotMatch(localAi, /Use \{ fixed: true \} with QB\.answer\.choice/);
});
