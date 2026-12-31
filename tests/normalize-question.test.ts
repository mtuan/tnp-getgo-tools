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

test("a figure at the end of only one language moves to the gallery for every language", () => {
  const draft = normalizeQuestionDraft({
    question_no: 7, answer,
    text_en: `Which can be traced?\n![Figure](${figure})`,
    text_vn: "Hình nào vẽ được?",
    image_datas: [figure],
  });
  assert.equal(draft.text_en, "Which can be traced?");
  assert.equal(draft.text_vn, "Hình nào vẽ được?");
  assert.deepEqual(draft.image_datas, [figure]);
  assert.deepEqual(normalizeQuestionDraft(draft), draft);
});

test("a trailing figure stays when another language places it mid-text", () => {
  const record = {
    question_no: 7, answer,
    text_en: `Which can be traced?\n![Figure](${figure})`,
    text_vn: `Xem ![Hình](${figure}) rồi trả lời.`,
    image_datas: [figure],
  };
  const draft = normalizeQuestionDraft(record);
  assert.equal(draft.text_en, record.text_en);
  assert.equal(draft.text_vn, record.text_vn);
});

test("Dynamic: a figure at the end of only the English text is fixed in code too", async () => {
  const fixed = questionService.createDynamicDraft({
    question_no: 7, answer, text_en: `Which can be traced?\n![Figure](${figure})`, text_vn: "Hình nào vẽ được?",
    image_datas: [figure],
  });
  const { formatQuestionCode } = await import("../src/features/quiz-editor/domain/question-dynamics.js");
  const record = await formatQuestionCode(fixed) as typeof fixed;
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  const generated = (await questionService.generateDynamic(draft, true)).question;
  assert.equal(generated.text_en, "Which can be traced?");
  assert.equal(generated.text_vn, "Hình nào vẽ được?");
  assert.deepEqual(generated.image_datas, [figure]);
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

test("normalization turns leftover PDF image markers in choices into inline images and drops their gallery copies", async () => {
  const { resolveSourceImageMarkers } = await import("../src/features/quiz-editor/domain/source-image-markers.js");
  const circle = "asset:page-001-image-004.png?size=custom&width=28&height=27";
  const square = "asset:page-001-image-008.png?size=custom&width=24&height=25";
  const record = {
    question_no: 2, text_en: "Which signs?", text_vn: "Dấu nào?", image_datas: [circle, square],
    answer: { type: "text_choice", choices: { A: "+ for image:p1-image-4 and × for image:p1-image-8", B: "× for and – for image:p1-image-9" }, correct: "A" },
  };
  const draft = normalizeQuestionDraft(record);
  const choices = (draft.answer as { choices: Record<string, string> }).choices;
  assert.equal(choices.A, `\\+ for\u00a0![Figure](${circle}) and × for\u00a0![Figure](${square})`);
  // No such file on the question: it stays for review, unless the quiz has it.
  assert.equal(choices.B, "× for and – for image:p1-image-9");
  assert.deepEqual(draft.image_datas, []);
  assert.deepEqual(normalizeQuestionDraft(draft), draft);
  const withAssets = resolveSourceImageMarkers(draft, ["page-001-image-009.png"]);
  assert.equal((withAssets.draft.answer as { choices: Record<string, string> }).choices.B, "× for and – for ![Figure](asset:page-001-image-009.png)");
  assert.deepEqual(withAssets.unresolved, []);
  assert.equal(resolveSourceImageMarkers({ question_no: 1, text_en: "See image:p6-figure-ab12cd." }, ["page-006-figure-ab12cd.png"]).draft.text_en,
    "See ![Figure](asset:page-006-figure-ab12cd.png).");
});

test("a choice is never a list and keeps its pictures with the word before them", async () => {
  const { normalizeChoiceMarkdown } = await import("../src/shared/domain/choice-markdown.js");
  assert.equal(normalizeChoiceMarkdown("+ for ![x](asset:a.png)"), "\\+ for\u00a0![x](asset:a.png)");
  assert.equal(normalizeChoiceMarkdown("- 5"), "\\- 5");
  assert.equal(normalizeChoiceMarkdown("* 3"), "\\* 3");
  assert.equal(normalizeChoiceMarkdown("1. first"), "1\\. first");
  assert.equal(normalizeChoiceMarkdown("-5"), "-5");
  assert.equal(normalizeChoiceMarkdown("2 + 3"), "2 + 3");
  assert.equal(normalizeChoiceMarkdown(normalizeChoiceMarkdown("+ for ![x](asset:a.png)")), "\\+ for\u00a0![x](asset:a.png)");
});

test("spaces between two prices are cleaned up like other text", async () => {
  const { collapseRepeatedSpaces } = await import("../src/features/quiz-editor/domain/normalize-question.js");
  assert.equal(collapseRepeatedSpaces("4 pens for $ 5.35 . Pam bought  1 eraser and 2 pens for $ 2.35."), "4 pens for $ 5.35 . Pam bought 1 eraser and 2 pens for $ 2.35.");
  assert.equal(collapseRepeatedSpaces("Find  $5 +  3$ now."), "Find $5 +  3$ now.");
});

test("a sequence or expression already on its own line stays there, while wrapped sentences still join", () => {
  const text = (value: string) => normalizeQuestionDraft({ question_no: 1, answer, text_en: value }).text_en;
  for (const kept of [
    "Find the value of\n100 – 98 + 96 – 94 + … + 8 – 6 + 4 – 2",
    "Tìm giá trị của\n100 – 98 + 96 – 94 + … + 8 – 6 + 4 – 2",
    "Find the value of\n$100 - 98 + 96 - 94 + \\ldots + 8 - 6 + 4 - 2$",
    "Find the next number in\n1, 4, 9, 16, …\nand explain",
  ]) assert.equal(text(kept), kept);
  assert.equal(text("Find the value of\n100 – 98 + 96 –\n94 + 92"), "Find the value of\n100 – 98 + 96 – 94 + 92");
  assert.equal(text("Find the value of 100 – 98\n+ 96 – 94"), "Find the value of\n100 – 98 + 96 – 94");
  assert.equal(text("Tom has 12 red\nand 5 blue balls"), "Tom has 12 red and 5 blue balls");
  assert.equal(text("The total number is\n12"), "The total number is 12");
});

test("equations printed under each other stay on their own lines", () => {
  const text = (value: string) => normalizeQuestionDraft({ question_no: 1, answer, text_en: value }).text_en;
  for (const kept of [
    "$\\triangle + \\triangle + \\triangle = 6$\n$\\square + \\triangle = 7$\nWhat is the value of $\\bigcirc$?",
    "1 liter = 1000 milliliter\n100 liter + 10 liter = (     ) milliliter",
    "$1 \\text{ liter} = 1000 \\text{ milliliter}$\n$100 \\text{ liter} + 10 \\text{ liter} = (\\ \\ \\ ) \\text{ milliliter}$",
  ]) assert.equal(text(kept), kept);
  assert.equal(text("Suppose that $\\frac{a}{b} = 2$ and the sum of\nboth numbers is 12."), "Suppose that $\\frac{a}{b} = 2$ and the sum of both numbers is 12.");
});
