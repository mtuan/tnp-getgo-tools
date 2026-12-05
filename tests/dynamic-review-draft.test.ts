import assert from "node:assert/strict";
import test from "node:test";
import { loadDynamicReviewDraft, resetDynamicReviewDraft } from "../src/features/v2/pages/dynamic-review-draft";

test("reset preserves an explicitly marked all-the-same correct option", async () => {
  const draft = await resetDynamicReviewDraft({ question_no: 5, text_en: "Which square?",
    dynamicValidation: { status: "error", diagnostics: ["Obsolete generator error"] },
    answer: { type: "text_choice", choices: { A: "A", B: "B", C: "C", D: "D", E: "they are all the same" },
      correct: "E", otherChoiceKey: "E" } });
  const result = await questionService.generateDynamic(draft, true);
  assert.equal(result.question.answer.otherChoiceKey, "E");
  assert.equal(result.question.answer.correct, "E");
  assert.equal(draft.dynamicValidation, undefined);
});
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
