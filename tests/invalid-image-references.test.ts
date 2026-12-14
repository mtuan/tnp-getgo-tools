import assert from "node:assert/strict";
import test from "node:test";
import { repairInvalidImageReferences } from "../src/features/quiz-editor/domain/invalid-image-references.js";
import { normalizeQuestionDraft } from "../src/features/quiz-editor/domain/normalize-question.js";
const leaked = "/Applications/Developments/TNP/Projects/tnp-getgo/.getgo-pdf-import-checkpoints/a5461ec9/content-v2/topics/ikmc-main-cadet/quizzes/ikmc-cadet-2024-euro/assets/page-003-image-030.png";
const missing = "/tmp/x/assets/gone.png";
test("rewrites to an existing asset and removes the rest", () => {
  const r = repairInvalidImageReferences({ question_no: 1,
    text_en: `Look:\n\n![](${leaked})\n\nWhich?`, text_vn: `Xem ![a](${missing}) đi`,
    answer: { type: "multiple", choices: { A: `![](${missing})`, B: "![](asset:ok.png)" }, correct: "A" },
    explanation: { en: `x ![](file://${missing})`, images: [leaked, missing, "asset:ok.png"] },
    image_datas: ["asset:ok.png", "https://e.com/a.png"],
    advancedDynamic: { questionGeneratorTs: `text: "![](${leaked})"`, paramsGeneratorTs: "", originParamsTs: "", explanationGeneratorTs: "", compiledJs: leaked },
  } as any, ["page-003-image-030.png", "ok.png"]);
  const d = r.draft as any;
  assert.equal(d.text_en, "Look:\n\n![](asset:page-003-image-030.png)\n\nWhich?");
  assert.equal(d.text_vn, "Xem  đi");
  assert.equal(d.answer.choices.A, "");
  assert.equal(d.answer.choices.B, "![](asset:ok.png)");
  assert.equal(d.explanation.en, "x ");
  assert.deepEqual(d.explanation.images, ["asset:page-003-image-030.png", "asset:ok.png"]);
  assert.deepEqual(d.image_datas, ["asset:ok.png", "https://e.com/a.png"]);
  assert.equal(d.advancedDynamic.questionGeneratorTs, `text: "![](asset:page-003-image-030.png)"`);
  assert.equal(d.advancedDynamic.compiledJs, leaked);
  assert.deepEqual([r.rewritten, r.removed], [2, 4]);
  assert.equal(normalizeQuestionDraft(d).text_vn, "Xem đi");
});
test("clean record is returned unchanged", () => {
  const rec = { question_no: 1, text_en: "![](asset:a.png) hi", image_datas: ["asset:a.png"] } as any;
  assert.equal(repairInvalidImageReferences(rec, []).draft, rec);
});
