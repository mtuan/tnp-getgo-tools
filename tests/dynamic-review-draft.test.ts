import assert from "node:assert/strict";
import test from "node:test";
import { loadDynamicReviewDraft } from "../src/features/v2/pages/dynamic-review-draft";
import { questionService } from "../src/features/quiz-editor/components/question-service";

test("opening a fixed dynamic question refreshes a stale draft from static content", async () => {
  const old = questionService.createDynamicDraft({
    question_no: 2,
    text_en: "Old question",
    text_vn: "Câu hỏi cũ",
    image_datas: ["asset:old.png"],
    answer: { type: "text_choice", correct: "B", choices: { A: "6", B: "7" } },
    reviewStages: { static: true, dynamic: true },
  });
  const record = { ...old, text_en: "New question", text_vn: "Câu hỏi mới", image_datas: ["asset:new.png"],
    answer: { type: "text_choice", correct: "A", choices: { A: "6", B: "7" } },
  };
  const draft = await loadDynamicReviewDraft(record);
  const { question } = await questionService.generateDynamic(draft, true);
  assert.equal(question.text_en, record.text_en);
  assert.equal(question.text_vn, record.text_vn);
  assert.deepEqual(question.image_datas, record.image_datas);
  assert.equal(question.answer.correct, "A");
  assert.deepEqual(draft.reviewStages, { static: true, dynamic: false });
  assert.equal(await loadDynamicReviewDraft(draft), draft);
});

test("opening a parameterized question preserves its saved generator", async () => {
  const record = questionService.createDynamicDraft({ question_no: 2, text_en: "Count.", answer: { type: "input", correct: "4" } });
  const parameterized = { ...record, advancedDynamic: { ...record.advancedDynamic!,
    paramsGeneratorTs: "() => ({ count: 4 })",
  } };
  assert.equal(await loadDynamicReviewDraft(parameterized), parameterized);
});
