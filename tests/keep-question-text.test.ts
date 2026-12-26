import assert from "node:assert/strict";
import test from "node:test";
import { keepPatchedQuestionText, keepQuestionText, sameQuestionContent } from "../src/features/ai/domain/keep-question-text.js";

const circles = "In your Answer Sheet, fill the circles with numbers 1 to 7 so that the sum of numbers along each line is 12.\nYou may only use each number once.";

test("format changes to the question text are allowed", () => {
  for (const [original, updated] of [
    [circles, circles.replace("\n", "\n\n")],
    ["Find the areaof the square.Round it.", "Find the area of the square. Round it."],
    ["What is ½x – 1 when x = 4?", "What is $\\frac{1}{2}x - 1$ when $x = 4$?"],
    ["Find (a + b)/c and 2 x 3.", "Find $\\frac{a + b}{c}$ and $2 \\times 3$."],
    ["Given d1, d2, . . ., d12 and {a, b}", "Given $d_1, d_2, \\ldots, d_{12}$ and $\\{a, b\\}$"],
    ["Area is x2 cm", "Area is $x^{2}$ cm"],
    ["Pick one:\nRed\nBlue", "Pick one:\n\n- Red\n- Blue"],
    ["Hình ![Hình](asset:a.png) có gì?", "Hình ![Hình](asset:b.png?width=20) có gì?"],
  ] as const) assert.equal(sameQuestionContent(original, updated), true, updated);
});

test("content changes to the question text are rejected", () => {
  for (const [original, updated] of [
    [circles, `${circles}\nEnter the numbers in order A to G.`],
    [circles, circles.replace("In your Answer Sheet, fill", "Fill")],
    [circles, circles.replace("1 to 7", "1 to 8")],
    ["Numbers 1 2 3", "Numbers 123"],
    ["Compute 2 + 3", "Compute $2 - 3$"],
    ["It costs $5.", "It costs 5."],
    ["Điền các số vào vòng tròn.", "Điền các số vào hình tròn."],
  ] as const) assert.equal(sameQuestionContent(original, updated), false, updated);
});

test("an AI revision keeps the original text when its content changed, per language", () => {
  const question = { question_no: 21, text_en: circles, text_vn: "Mỗi số chỉ dùng một lần." };
  const revision = { textEn: `${circles} Letters A to G name the circles.`, textVi: "Mỗi số chỉ\ndùng một lần.", unit: "", choices: [] };
  const result = keepQuestionText(question, revision);
  assert.equal(result.kept, true);
  assert.equal(result.revision.textEn, circles);
  assert.equal(result.revision.textVi, revision.textVi);
});

test("dynamic conversation patches cannot change question text content", () => {
  const question = { question_no: 21, text_en: circles };
  const answer = { path: "/answer", operation: "set", value: { correct: "4" }, reason: "" } as const;
  const text = (value: string) => ({ path: "/text_en", operation: "set", value, reason: "" }) as const;
  assert.deepEqual(keepPatchedQuestionText(question, [answer, text("New question")]), { changes: [answer], kept: true });
  assert.equal(keepPatchedQuestionText(question, [answer, text(circles.replace("\n", " "))]).changes.length, 2);
});
