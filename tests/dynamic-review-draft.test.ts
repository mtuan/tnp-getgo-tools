import assert from "node:assert/strict";
import test from "node:test";
import { loadDynamicReviewDraft } from "../src/features/v2/pages/dynamic-review-draft";
import { questionService } from "../src/features/quiz-editor/components/question-service";

test("opening a fixed dynamic question preserves authored content despite static differences", async () => {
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
  assert.equal(question.text_en, "Old question");
  assert.equal(question.text_vn, "Câu hỏi cũ");
  assert.deepEqual(question.image_datas, ["asset:old.png"]);
  assert.equal(question.answer.correct, "B");
  assert.equal(draft, record);
  assert.equal(await loadDynamicReviewDraft(draft), draft);
});

test("opening a parameterized question preserves its saved generator", async () => {
  const record = questionService.createDynamicDraft({ question_no: 2, text_en: "Count.", answer: { type: "input", correct: "4" } });
  const parameterized = { ...record, advancedDynamic: { ...record.advancedDynamic!,
    paramsGeneratorTs: "() => ({ count: 4 })",
  } };
  assert.equal(await loadDynamicReviewDraft(parameterized), parameterized);
});
