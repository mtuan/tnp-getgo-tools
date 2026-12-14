import assert from "node:assert/strict";
import test from "node:test";
import { questionService } from "../src/features/quiz-editor/components/question-service.js";
import { normalizeQuestionDraft } from "../src/features/quiz-editor/domain/normalize-question.js";
import { normalizeQuestionWithDynamic } from "../src/features/quiz-editor/domain/normalize-question-with-dynamic.js";

const answer = { type: "multiple", choices: { A: "2", B: "3" }, correct: "B" };
const figure = "asset:figure.png";

test("normalization removes redundant Vietnamese choices and extracts one shared trailing figure", () => {
  const draft = normalizeQuestionDraft({
    question_no: 1,
    text_en: `What number?\n\n![Figure](${figure})`,
    text_vn: `Số nào?\n\n![Hình](${figure})\nA. Hai\nB. Ba`,
    answer,
    explanation: { en: "Count.\n\n- One\n\n- Two\n\n\nThat gives two.", images: [] },
  });
  assert.equal(draft.text_en, "What number?");
  assert.equal(draft.text_vn, "Số nào?");
  assert.deepEqual(draft.image_datas, [figure]);
  assert.deepEqual(draft.answer, answer);
  assert.equal((draft.explanation as { en: string }).en, "Count.\n- One\n- Two\n\nThat gives two.");
  assert.deepEqual(normalizeQuestionDraft(draft), draft);
});

test("a gallery image remains available when one language uses it inline", () => {
  const draft = normalizeQuestionDraft({
    question_no: 1, answer, text_en: "Use the picture.", text_vn: `Xem ![hình](${figure}).`,
    image_datas: [figure, figure],
  });
  assert.deepEqual(draft.image_datas, [figure]);
});

test("normalization aligns fixed Dynamic images with Static without editing the saved record", async () => {
  const fixed = questionService.createDynamicDraft({
    question_no: 1, answer, text_en: "What number?", text_vn: "Số nào?\nA. Hai\nB. Ba",
  });
  const record = { ...fixed, image_datas: [figure] };
  const original = await questionService.generateDynamic(record, true);
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  assert.match(String(record.text_vn), /A\. Hai/u);
  assert.equal(draft.text_vn, "Số nào?");
  const { question } = await questionService.generateDynamic(draft, true);
  assert.equal(question.text_vn, "Số nào?");
  assert.deepEqual(question.image_datas, [figure]);
  assert.deepEqual(question.answer, original.question.answer);
  assert.deepEqual(await normalizeQuestionWithDynamic(draft, ""), { draft, dynamicNeedsReview: false });
});

test("normalization trims duplicate options from a parameterized Vietnamese prompt", async () => {
  const record = {
    question_no: 19,
    text_en: "Which of Andi and Dani is older?",
    text_vn: "Andi và Dani, ai lớn tuổi hơn?",
    answer,
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ name: 'Betti' })",
      originParamsTs: "{ name: 'Andi' }",
      explanationGeneratorTs: "() => ({})",
      questionGeneratorTs: `({ name }) => ({
        question_no: 19,
        text_en: QB.fmt\`Which of \${name} and Dani is older?\`,
        text_vn: QB.fmt\`\${name} và Dani, ai lớn tuổi hơn?
          A. \${name}
          B. Dani
        \`,
        answer: QB.answer.fixedChoice("B", [name, "Dani"]),
      })`,
    },
  };
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  const { question } = await questionService.generateDynamic(draft);
  assert.equal(question.text_vn, "Betti và Dani, ai lớn tuổi hơn?");
  assert.deepEqual(question.answer.choices, { A: "Betti", B: "Dani" });
});
