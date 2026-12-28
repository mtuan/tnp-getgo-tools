import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { conversationCommands } from "../src/features/ai/domain/conversation-commands.js";
import { questionRecord } from "../src/features/ai/main/answer-verification-jobs.js";
import { saveReextractedImages } from "../src/features/ai/main/reextracted-images.js";
import { undoStaticReviewFields } from "../src/features/quiz-editor/domain/static-review-undo.js";
import type { CompetitionQuestionV2 } from "../src/features/topics/domain/content-v2.js";
import { folderManifest } from "../src/features/topics/domain/content-v3-folder-manifest.js";
import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../src/shared/domain/models.js";

// The job manager loads code that uses Electron, which plain Node does not have.
registerHooks({ resolve: (specifier, context, next) => specifier === "electron"
  ? { url: "data:text/javascript,export const app = {}, nativeImage = {}, BrowserWindow = class {}, ipcMain = {}, dialog = {}, shell = {}, net = {}, session = {}, utilityProcess = {}; export default {};", shortCircuit: true }
  : next(specifier, context) });

const result = (imageRevision: Partial<NonNullable<StaticQuestionAnswerResult["imageRevision"]>>, more = {}) => ({
  imageRevision: { imageOnly: true, choices: {}, ...imageRevision }, correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "test", ...more,
}) as StaticQuestionAnswerResult;
const newOptions = { A: "asset:new-a.png?size=custom&width=10&height=10", B: "asset:new-b.png?size=custom&width=10&height=10" };

test("only the image-only commands save their images by themselves", () => {
  assert.deepEqual(conversationCommands.filter(command => command.savesImages).map(command => command.name), ["/combine-question-image", "/extract-option-images", "/re-extract-images", "/clean-image", "/remove-watermark"]);
});

test("extracted option images are saved into the question, can be undone, and never overwrite edits", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-reextracted-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const quizDirectory = path.join(root, "content-v3", "math", "quiz-one");
  const file = path.join(quizDirectory, "questions", "q2.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(path.join(root, "content-v3", "math", "manifest.json"), JSON.stringify(folderManifest("topic",
    { schemaVersion: 2, id: "math", type: "competition", title: "Math", subject: "mathematics" })));
  const manifestPath = path.join(quizDirectory, "manifest.json");
  await fs.writeFile(manifestPath, JSON.stringify(folderManifest("quiz",
    { schemaVersion: 2, id: "quiz-one", topicId: "math", type: "competition-paper", title: "Quiz one", grade: "3", round: "main", year: "2005" })));
  const original = { schemaVersion: 2, id: "q2", order: 1, type: "competition-question", status: "reviewed", reviewStages: { static: true, dynamic: true },
    text: { en: "Which shape?", vi: "Hình nào?" }, assets: ["asset:all.png"],
    answer: { type: "image_choice", choices: { A: "asset:old-a.png", B: "asset:old-b.png" }, correct: "B" } };
  await fs.writeFile(file, JSON.stringify(original));
  const read = async () => JSON.parse(await fs.readFile(file, "utf8")) as CompetitionQuestionV2;
  const question = questionRecord(await read()) as ContestQuizQuestionRecord;
  const save = (value: StaticQuestionAnswerResult, submitted = question) =>
    saveReextractedImages(root, { route: "/v2/topics/content-v3/math/quizzes/quiz-one/q2", manifestPath, question: submitted }, value);

  assert.deepEqual(await save(result({ body: [] })), { status: "draft", reason: "images-removed" });
  assert.deepEqual(await save(result({ choices: newOptions }, { availableImages: ["asset:left.png"] })), { status: "draft", reason: "unplaced-images" });
  assert.deepEqual(await save(result({ choices: newOptions }), { ...question, text_en: "Edited?" }), { status: "draft", reason: "question-edited" });
  assert.deepEqual(await save(result({ choices: { A: "Three" } })), { status: "draft", reason: "option-text" });
  assert.deepEqual(await save(result({})), { status: "unchanged" });
  assert.deepEqual(await read(), original);

  assert.deepEqual(await save(result({ choices: newOptions, body: [] })), { status: "saved" });
  const saved = await read();
  assert.deepEqual([saved.answer, saved.assets, saved.text, saved.status, saved.reviewStages],
    [{ ...original.answer, choices: newOptions }, [], original.text, "pending", { static: false, dynamic: true }]);
  const undone = undoStaticReviewFields(questionRecord(saved) as ContestQuizQuestionRecord, saved.staticReviewHistory!.at(-1)!, ["answer", "assets"]);
  assert.deepEqual([undone.answer, undone.image_datas], [original.answer, original.assets]);
  // The question changed since the AI saw it.
  assert.deepEqual(await save(result({ choices: { A: "asset:newer.png" } })), { status: "draft", reason: "question-edited" });

  // The same through the job: saved without a draft for /extract-option-images, a draft as before for /missing-image.
  const { DynamicQuestionAiJobManager } = await import("../src/features/ai/main/dynamic-question-ai-jobs.js");
  const { LocalAiService } = await import("../src/features/ai/main/local-ai.js");
  await fs.mkdir(path.join(quizDirectory, "assets"));
  for (const name of ["job-a.png", "job-b.png"]) await fs.writeFile(path.join(quizDirectory, "assets", name), "png");
  const choices = { A: "asset:job-a.png?size=custom&width=10&height=10", B: "asset:job-b.png?size=custom&width=10&height=10" };
  t.mock.method(LocalAiService.prototype, "answerStaticQuestion", async () => result({ choices }));
  const manager = new DynamicQuestionAiJobManager(root, { workspacePath: root } as never, async () => root);
  const run = async (instructions: string) => {
    await fs.writeFile(file, JSON.stringify({ ...original, assets: [], answer: { ...original.answer, choices: newOptions } }));
    for (const name of ["new-a.png", "new-b.png"]) await fs.writeFile(path.join(quizDirectory, "assets", name), "png");
    const { id } = await manager.start({ operation: "answer", instructions, manifestPath, route: "/v2/topics/content-v3/math/quizzes/quiz-one/q2",
      question: questionRecord(await read()), context: { conversationMode: true }, updateText: true, solveQuestion: false } as never);
    for (let tries = 0; tries < 200; tries += 1) {
      const job = await manager.get(id);
      if (job && !["queued", "running"].includes(job.status)) return job;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error("The job did not finish.");
  };
  const extracted = await run("/extract-option-images cut off at the right");
  assert.deepEqual([extracted.status, extracted.draftStatus, extracted.autoSaved, extracted.error], ["completed", "saved", true, undefined]);
  assert.deepEqual((await read()).answer.choices, choices);
  const cleaned = await run("/clean-image at the bottom");
  assert.deepEqual([cleaned.draftStatus, cleaned.autoSaved], ["saved", true]);
  const missing = await run("/missing-image");
  assert.deepEqual([missing.status, missing.draftStatus, missing.autoSaved], ["completed", "pending", undefined]);
  assert.deepEqual((await read()).answer.choices, newOptions);
});
