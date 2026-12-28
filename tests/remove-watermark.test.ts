import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { contextConversationCommands, findConversationCommand, findDynamicConversationCommand, removeWatermarkCommand } from "../src/features/ai/domain/conversation-commands.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";

registerHooks({ resolve: (specifier, context, next) => specifier === "electron"
  ? { url: "data:text/javascript,export const app = {}, nativeImage = {}; export default {};", shortCircuit: true } : next(specifier, context) });
const { questionImageAssets, swapQuestionImages, watermarkReply } = await import("../src/features/ai/main/remove-watermark.js");

test("/remove-watermark is a Static command, for context passages too", () => {
  assert.equal(findConversationCommand("/remove-watermark"), removeWatermarkCommand);
  assert.ok(contextConversationCommands.includes(removeWatermarkCommand));
  assert.equal(findDynamicConversationCommand("/remove-watermark"), undefined);
});

test("only the image files change: wording, sizes and other options stay", () => {
  const question = { question_no: 1, text_en: "See ![Figure](asset:a.png?size=custom&width=10&height=9) here.", text_vn: "Xem hình.",
    image_datas: ["asset:a.png?size=custom&width=10&height=9", "asset:b.png"],
    answer: { type: "image_choice", choices: { A: "asset:c.png?size=custom&width=5&height=5", B: "Three" }, correct: "A" } } as unknown as ContestQuizQuestionRecord;
  assert.deepEqual(questionImageAssets(question), ["a.png", "b.png", "c.png"]);
  const imageRevision = swapQuestionImages(question, new Map([["a.png", "a2.png"], ["c.png", "c2.png"]]));
  const result = { imageRevision, correctChoice: "", correctValue: "", explanation: { en: "", vi: "" }, model: "local" };
  assert.deepEqual(applyAiAnswer(structuredClone(question), result), JSON.parse(JSON.stringify(question).replaceAll("a.png", "a2.png").replaceAll("c.png", "c2.png")));
  assert.deepEqual(applyAiAnswer(structuredClone(question), { ...result, imageRevision: swapQuestionImages(question, new Map()) }), question);
});

test("the reply says what was removed and what still shows the mark", () => {
  const cleaned = { status: "cleaned", output: "", width: 1, height: 1, displayWidth: 1, displayHeight: 1 } as const;
  assert.equal(watermarkReply({ removable: true, remaining: false, images: [cleaned, { status: "in-picture" }] }, "en"),
    "Removed the watermark from 1 image. 1 image still shows it, because the mark is part of the picture itself.");
  assert.equal(watermarkReply({ removable: true, remaining: false, images: [{ status: "clean" }] }, "en"), "None of the question's images show the watermark.");
  assert.match(watermarkReply({ removable: false, remaining: true, images: [] }, "vi"), /^Không xóa được dấu mờ/);
});
