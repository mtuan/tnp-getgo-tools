import assert from "node:assert/strict";
import test from "node:test";
import { questionService } from "../src/features/quiz-editor/components/question-service.js";
import { normalizeQuestionDraft, normalizeQuestionText } from "../src/features/quiz-editor/domain/normalize-question.js";
import { normalizeQuestionWithDynamic } from "../src/features/quiz-editor/domain/normalize-question-with-dynamic.js";
import { ownLineText } from "../src/features/quiz-editor/domain/own-line-maths.js";

const split = (en: string, vi?: string) => vi === undefined ? ownLineText(en, "en") : [ownLineText(en, "en"), ownLineText(vi, "vi")];

test("expressions and sequences move to their own line, and Normalize keeps them there", () => {
  const maths = "$2 + 3 - 4 + 2 + 3 - 4 + 2 + 3 - 4 + 2 + 3 - 4$";
  assert.deepEqual(split(`Find the value of ${maths}.`, `Tính giá trị của ${maths}.`), [`Find the value of\n${maths}`, `Tính giá trị của\n${maths}`]);
  assert.deepEqual(split("Find the value of $9 + 2 + 1 + 8 + 3$.", "Tìm giá trị của $9 + 2 + 1 + 8 + 3$."),
    ["Find the value of\n$9 + 2 + 1 + 8 + 3$", "Tìm giá trị của\n$9 + 2 + 1 + 8 + 3$"]);
  assert.equal(split("Find the value of 79 : 13 + 90 : 39 − 10 : 26."), "Find the value of\n79 : 13 + 90 : 39 − 10 : 26");
  assert.equal(split("Find the unit digit of $A$ if $A = \\underbrace{3 \\times 3 \\times \\ldots \\times 3}_{\\text{100's}}$."),
    "Find the unit digit of $A$ if\n$A = \\underbrace{3 \\times 3 \\times \\ldots \\times 3}_{\\text{100's}}$");
  assert.equal(split("The value of $28 + 4 \\times 9$ is:"), "The value of\n$28 + 4 \\times 9$\nis:");
  const parity = split("Determine the result of $1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9$ is odd or even?") as string;
  assert.equal(parity, "Determine the result of\n$1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9$\nis odd or even?");
  assert.equal(normalizeQuestionText(parity), parity);
  assert.equal(split("What is the next number in the sequence 1, 4, 9, 16, 25, 36, …?"), "What is the next number in the sequence\n1, 4, 9, 16, 25, 36, …?");
});

test("two-number maths, plain number lists and equations stay in their sentence", () => {
  for (const text of [
    "Find the value of $26 + 19$.",
    "Find the value of 0,47 × 1000.",
    "Choose 3 digits from 2, 4, 6, 8, 9 to form 3-digit numbers.",
    "Four points lie on a line. The distances between them are, in increasing order: 2, 3, 7, 11, 12, 14.",
    "A box has the dimensions $24 \\times 24 \\times 64$ and a price of $5 + $3 + $2.",
    "Find the value of\n$2 + 3 - 4 + 2 + 3 - 4 + 2 + 3 - 4 + 2$",
  ]) assert.equal(split(text), text);
});

test("maths on its own line loses the dot or comma after it, but keeps a question mark and a row of dots", () => {
  assert.equal(split("Find the value of\n$1 + 2 + 3$."), "Find the value of\n$1 + 2 + 3$");
  assert.equal(split("Given the sequence 1, 3, 5, 7, 9, …. Find the next number."), "Given the sequence\n1, 3, 5, 7, 9, …\nFind the next number.");
  for (const text of [
    "What is the value of\n$1 + 2 + 3$?",
    "Find the next number in the sequence\n1, 3, 5, 7, ...",
    "Find the next number in the sequence\n1, 3, 5, 7, . . .",
    "Solve the system\n$x + y = 3$,\n$x - y = 1$.",
    "Factor:\na) $4x^2 - 25$;\nb) $x^2 + 2xy$.",
    "Tom has 3 apples.\n$1 + 2 = 3$.",
  ]) assert.equal(split(text), text);
  const text = split("Find the value of $1 + 2 + 3$. Explain.") as string;
  assert.equal(normalizeQuestionText(text), text);
});

test("Normalize moves the maths in Static and in a Dynamic version with its own numbers", async () => {
  const answer = { type: "multiple", choices: { A: "9", B: "10" }, correct: "A" };
  const record = {
    question_no: 8, answer, text_en: "Find the value of $2 + 3 + 4$.", text_vn: "Tìm giá trị của $2 + 3 + 4$.",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ a: QB.rnd.int(5, 9) })",
      originParamsTs: "{ a: 2 }",
      explanationGeneratorTs: "() => ({})",
      questionGeneratorTs: `({ a }) => ({
        question_no: 8,
        text_en: QB.fmt\`Find the value of $\${a} + 3 + 4$.\`,
        text_vn: QB.fmt\`Tìm giá trị của $\${a} + 3 + 4$.\`,
        answer: QB.answer.fixedChoice("A", [a + 7, a + 8].map(String)),
      })`,
    },
  };
  assert.equal(normalizeQuestionDraft(record).text_en, "Find the value of\n$2 + 3 + 4$");
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  assert.equal(draft.text_vn, "Tìm giá trị của\n$2 + 3 + 4$");
  assert.equal((await questionService.generateDynamic(draft, true)).question.text_en, draft.text_en);
  assert.match(String((await questionService.generateDynamic(draft)).question.text_en), /^Find the value of\n\$[5-9] \+ 3 \+ 4\$$/u);
});
