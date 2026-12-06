import assert from "node:assert/strict";
import test from "node:test";
import type { ContestQuizQuestionRecord } from "../src/shared/domain/models.js";
import { undoStaticReviewFields } from "../src/features/quiz-editor/domain/static-review-undo.js";

const record: ContestQuizQuestionRecord = {
  question_no: 1,
  category: "New category",
  text_en: "New English",
  text_vn: "Tiếng Việt mới",
  image_datas: ["asset:new.png"],
  answer: { type: "text_choice", correct: "B", choices: { A: "Old", B: "New" } },
  explanation: { en: "New explanation", images: [] },
};

const entry: NonNullable<ContestQuizQuestionRecord["staticReviewHistory"]>[number] = {
  id: "change-1",
  changedAt: "2026-12-06T00:00:00.000Z",
  before: {
    category: "Old category",
    text: { en: "Old English", vi: "Tiếng Việt cũ" },
    assets: ["asset:old.png"],
    answer: { type: "text_choice", correct: "A", choices: { A: "Old", B: "New" } },
    explanation: { en: "Old explanation", images: [] },
  },
  after: {
    category: "New category",
    text: { en: "New English", vi: "Tiếng Việt mới" },
    assets: ["asset:new.png"],
    answer: { type: "text_choice", correct: "B", choices: { A: "Old", B: "New" } },
    explanation: { en: "New explanation", images: [] },
  },
};

test("undoes one static-review field without changing other fields", () => {
  const restored = undoStaticReviewFields(record, entry, ["text.en"]);
  assert.equal(restored.text_en, "Old English");
  assert.equal(restored.text_vn, "Tiếng Việt mới");
  assert.equal(restored.category, "New category");
  assert.equal((restored.answer as Record<string, unknown>).correct, "B");
});

test("undoes all selected static-review fields", () => {
  const restored = undoStaticReviewFields(record, entry, [
    "category", "text.en", "text.vi", "assets", "answer.correct", "explanation.en",
  ]);
  assert.equal(restored.category, "Old category");
  assert.equal(restored.text_en, "Old English");
  assert.equal(restored.text_vn, "Tiếng Việt cũ");
  assert.deepEqual(restored.image_datas, ["asset:old.png"]);
  assert.equal((restored.answer as Record<string, unknown>).correct, "A");
  assert.equal((restored.explanation as { en?: string }).en, "Old explanation");
});
