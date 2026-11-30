import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { reflectDynamicIntoExistingStaticFields } from "../src/features/quiz-editor/domain/reflect-dynamic-static-fields.js";

test("reflects dynamic values only into existing top-level static fields", () => {
  const persisted = {
    question_no: 11,
    category: "4 MARKS",
    text_en: "Static question",
    image_datas: [],
    answer: { type: "text_choice" },
    advancedDynamic: {
      paramsGeneratorTs: "() => ({})",
      questionGeneratorTs: "() => ({})",
      originParamsTs: "{}",
      explanationGeneratorTs: "() => ({})",
    },
  } as ContestQuizQuestionRecord;
  const reflected = reflectDynamicIntoExistingStaticFields(
    persisted,
    structuredClone(persisted),
    {
      question_no: 11,
      category: "Generated category",
      text_en: "Generated question",
      text_vn: "Bản dịch mới",
      image_datas: ["asset:figure.png"],
      answer: { type: "text_choice", correct: "C", choices: { A: 1, C: 3 } },
      explanation: { en: "Generated explanation", vi: "Lời giải" },
    },
  );

  assert.equal(reflected.category, "Generated category");
  assert.equal(reflected.text_en, "Generated question");
  assert.deepEqual(reflected.image_datas, ["asset:figure.png"]);
  assert.deepEqual(reflected.answer, {
    type: "text_choice",
    correct: "C",
    choices: { A: 1, C: 3 },
  });
  assert.equal(reflected.text_vn, undefined);
  assert.equal(reflected.explanation, undefined);
  assert.deepEqual(reflected.advancedDynamic, persisted.advancedDynamic);
});
