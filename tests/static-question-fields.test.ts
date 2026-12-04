import assert from "node:assert/strict";
import test from "node:test";
import { mergeStaticQuestionFields } from "../src/features/quiz-editor/domain/static-question-fields.js";

test("merges static editor fields without changing dynamic draft code", () => {
  const target = { question_no: 6, text_en: "Old", answer: { correct: "E" },
    advancedDynamic: { paramsGeneratorTs: "new params", questionGeneratorTs: "new question",
      originParamsTs: "new origin", explanationGeneratorTs: "new explanation" } } as any;
  const source = { ...target, text_en: "Edited", answer: { correct: "D" },
    advancedDynamic: { ...target.advancedDynamic, questionGeneratorTs: "must not copy" } };
  const merged = mergeStaticQuestionFields(target, source);
  assert.equal(merged.text_en, "Edited");
  assert.equal(merged.answer.correct, "D");
  assert.equal(merged.advancedDynamic?.questionGeneratorTs, "new question");
});

test("removes optional static fields cleared by the editor", () => {
  const target = { question_no: 6, text_en: "Question", image_datas: ["asset:old.png"],
    advancedDynamic: { questionGeneratorTs: "code" } } as any;
  const merged = mergeStaticQuestionFields(target, { question_no: 6, text_en: "Question" } as any);
  assert.equal(Object.hasOwn(merged, "image_datas"), false);
  assert.equal(merged.advancedDynamic?.questionGeneratorTs, "code");
});
