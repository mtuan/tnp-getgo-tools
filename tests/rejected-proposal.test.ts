import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import { checkLatexProposal } from "../src/features/ai/domain/latex-proposal.js";
import { previewRejectedProposal, RejectedProposalError } from "../src/features/ai/domain/rejected-proposal.js";
import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../src/shared/domain/models.js";

// The job manager loads code that uses Electron, which plain Node does not have.
registerHooks({ resolve: (specifier, context, next) => specifier === "electron"
  ? { url: "data:text/javascript,export const app = {}, nativeImage = {}, BrowserWindow = class {}, ipcMain = {}, dialog = {}, shell = {}, net = {}, session = {}, utilityProcess = {}; export default {};", shortCircuit: true }
  : next(specifier, context) });

const digits = "abc is a 3-digit number. How many pairs (abc, def) have abc - def = 198?";
const question = { question_no: 15, text_en: digits, text_vn: "abc là số có 3 chữ số.", answer: { type: "input", correct: "18" },
  explanation: { en: "18", vi: "18" }, image_datas: [], reviewStages: { static: true, dynamic: false } } as unknown as ContestQuizQuestionRecord;
const barred = digits.replace(/\b(abc|def)\b/g, "$\\overline{$1}$");
const latex = (record: ContestQuizQuestionRecord, text: string) => checkLatexProposal(record, { edits: [{ id: "text_en", text }] });

test("a LaTeX conversion may put the bar over a number written with letters", () => {
  assert.equal(latex(question, barred).latexRevision.length, 1);
  assert.equal(latex(question, barred).rejected, undefined);
  // Without digits in the question, abc can be a product; a bar that was there can't go.
  const product = { ...question, text_en: "Find abc.", text_vn: "Tìm abc." } as ContestQuizQuestionRecord;
  assert.equal(latex(product, "Find $\\overline{abc}$.").latexRevision.length, 0);
  assert.equal(latex({ ...question, text_en: barred } as ContestQuizQuestionRecord, digits).latexRevision.length, 0);
  assert.equal(latex(question, barred.replace("198", "189")).latexRevision.length, 0);
});

const job = (result: StaticQuestionAnswerResult) => {
  const { rejected, ...accepted } = result;
  return { input: { question }, result: accepted, rejected } as unknown as DynamicQuestionAiJob;
};
const base = { correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "" };

test("a refused edit can be applied, shows a change of wording and asks for a new review", () => {
  const refused = job({ ...base, ...latex(question, barred.replace("198", "189")) });
  const changes = previewRejectedProposal(refused, question);
  assert.ok(changes && changes !== "stale");
  assert.deepEqual([changes.changesWording, changes.differences.map(item => item.path), changes.proposed.reviewStages],
    [true, ["text_en"], { static: false, dynamic: false }]);
  assert.match(String(changes.proposed.text_en), /189/);
  assert.equal(previewRejectedProposal(refused, { ...question, text_en: "Edited later." } as ContestQuizQuestionRecord), "stale");
  assert.equal(previewRejectedProposal(refused, changes.proposed), undefined);
  assert.equal(previewRejectedProposal(job({ ...base, latexRevision: [] }), question), undefined);
});

test("an edit with an unknown image is never offered", () => {
  assert.equal(latex(question, `${digits}\n![New](asset:new.png)`).rejected, undefined);
});

test("a free edit keeps the refused wording, and a wrong explanation fails with its result", async () => {
  const output = (textEn: string, en: string) => ({ aiResponse: "Done.", correctChoice: "", correctValue: "18",
    explanation: { en, vi: "Đáp án là 18." }, revision: { textEn, textVi: question.text_vn, unit: "", choices: [], bodyImages: null } });
  const run = (value: unknown) => solveStaticQuestion({ generate: async () => ({ model: "test", output: value }) } as unknown as CliAiProvider,
    { question, comment: "tidy", revisionInstruction: "tidy" });
  const result = await run(output("Count the pairs.", "The answer is 18."));
  assert.equal(result.revision?.textEn, digits);
  assert.equal(result.rejected?.result.revision?.textEn, "Count the pairs.");
  await assert.rejects(run(output(digits, "The answer is 20.")), (cause: unknown) =>
    cause instanceof RejectedProposalError && cause.rejected.result.explanation.en === "The answer is 20.");
});

test("a quiz-wide job's refused result waits on the question and is replaced or cleared by the next one", async () => {
  const { DynamicQuestionAiJobManager } = await import("../src/features/ai/main/dynamic-question-ai-jobs.js");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-rejected-"));
  try {
    const manager = new DynamicQuestionAiJobManager(directory, {});
    const rejected = latex(question, barred.replace("198", "189")).rejected!;
    const item = { jobId: "job", route: "/v2/topics/content-v3/t/quizzes/q/q15", manifestPath: "/q/manifest.json", question, context: {}, instructions: "/latex", operation: "answer" as const };
    await manager.handOffRejected({ ...item, outcome: { rejected } });
    await manager.handOffRejected({ ...item, outcome: { rejected } });
    const { jobs } = await manager.list();
    assert.deepEqual(jobs.map(entry => [entry.status, entry.draftStatus, Boolean(entry.rejected)]), [["completed", undefined, true]]);
    await manager.handOffRejected(item);
    assert.equal((await manager.list()).jobs.length, 0);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});
