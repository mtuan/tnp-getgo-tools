import assert from "node:assert/strict";
import test from "node:test";
import { solveStaticQuestion } from "../src/features/ai/main/local-ai.js";
import type { CliAiProvider } from "../src/features/ai/main/cli-ai-provider.js";
import { checkLatexText, keepLatexPatches } from "../src/features/ai/domain/latex-question-text.js";
import { applyAiAnswer } from "../src/features/quiz-editor/domain/apply-ai-answer.js";

const image = "![Figure](asset:sums.png?size=custom&width=218&height=189)";
const en = `It is known that\n${image}\nEvaluate\n1 × 9 + 2 × 9 + ………+ 9 × 9`;
const vi = en.replace("It is known that", "Biết rằng").replace("Evaluate", "Tính");
const formula = "$$\\begin{aligned}5 \\times 2 &= 5 + 6 \\\\ &= 11;\\end{aligned}$$";
const latex = (text: string) => text.replace(image, formula).replace("1 × 9 + 2 × 9 + ………+ 9 × 9", "$1 \\times 9 + 2 \\times 9 + \\ldots + 9 \\times 9$");
const ok = (original: string, updated: string, options = {}) => checkLatexText(original, updated, options).problem === undefined;

test("a picture of equations and existing math may become LaTeX", () => {
  assert.equal(ok(en, latex(en)), true);
  assert.deepEqual(checkLatexText(en, latex(en)).replaced, ["sums.png"]);
  assert.equal(ok("Find the value.", `Find the value.\n${formula}`, { bodyImageRemoved: true }), true);
});

test("a LaTeX conversion still cannot change content", () => {
  for (const updated of [
    latex(en).replace("Evaluate", "Evaluate the sum"),
    `${latex(en)}\nGive one number.`,
    latex(en).replace("2 \\times 9", "3 \\times 9"),
    en.replace(image, "Five times two is eleven."),
    en.replace(`${image}\n`, ""),
    en.replace("sums.png", "other.png"),
  ]) assert.equal(ok(en, updated), false, updated);
  assert.equal(ok("Find the value.", `Find the value.\n${formula}`), false);
});

const answer = { type: "input", correct: "729" };
const run = (question: Record<string, unknown>, edits: Array<{ id: string; text: string }>, removedBodyImages: string[] = []) => {
  const provider = { generate: async request => {
    assert.deepEqual(request.payload.context, { sourceOnly: true, imagePaths: ["/quiz/assets/sums.png"] });
    return { model: "test", output: { reply: "Done.", edits, removedBodyImages } };
  } } as CliAiProvider;
  return solveStaticQuestion(provider, { question: { question_no: 5, answer, ...question }, formatLatex: true, comment: "/latex", imagePaths: ["/quiz/assets/sums.png"] });
};

test("/latex replaces an inline image, reopens the review and says so", async () => {
  const question = { question_no: 5, answer, text_en: en, text_vn: vi, image_datas: [], reviewStages: { static: true, dynamic: true } };
  const result = await run(question, [{ id: "text_en", text: latex(en) }, { id: "text_vn", text: latex(vi) }]);
  const applied = applyAiAnswer(question, result);
  assert.deepEqual([applied.text_en, applied.text_vn], [latex(en), latex(vi)]);
  assert.deepEqual(applied.reviewStages, { static: false, dynamic: true });
  assert.match(result.aiResponse!, /Image replaced by LaTeX: sums\.png/);
});

test("/latex removes a body image only when every language has its LaTeX", async () => {
  const question = { question_no: 5, answer, text_en: "Evaluate.", text_vn: "Tính.", image_datas: ["asset:sums.png", "asset:diagram.png"] };
  const edits = [{ id: "text_en", text: `${formula}\nEvaluate.` }, { id: "text_vn", text: `${formula}\nTính.` }];
  assert.deepEqual(applyAiAnswer(question, await run(question, edits, ["asset:sums.png"])).image_datas, ["asset:diagram.png"]);
  const half = await run(question, edits.slice(0, 1), ["asset:sums.png"]);
  assert.deepEqual([half.latexRevision, half.latexImages], [[], undefined]);
  assert.match(half.aiResponse!, /Not changed: English text.*Image kept: sums\.png/s);
});

test("a refused edit names its field and reason", async () => {
  const result = await run({ text_en: en, text_vn: vi }, [{ id: "text_vn", text: vi.replace("Tính", "Hãy tính") }]);
  assert.deepEqual(result.latexRevision, []);
  assert.match(result.aiResponse!, /Not changed: Vietnamese text, because its words, numbers or symbols changed/);
});

test("a free AI edit may replace an image only when its message asks for LaTeX", async () => {
  const question = { question_no: 5, answer, text_en: en, text_vn: vi, image_datas: [] };
  const provider = { generate: async () => ({ model: "test", output: { aiResponse: "Done.", correctChoice: "", correctValue: "729",
    explanation: { en: "The answer is 729.", vi: "Đáp án là 729." },
    revision: { textEn: latex(en), textVi: latex(vi), unit: "", choices: [], bodyImages: null } } }) } as unknown as CliAiProvider;
  const edit = (message: string) => solveStaticQuestion(provider, { question, comment: message, revisionInstruction: message });
  assert.equal((await edit("turn the picture into latex")).revision?.textEn, latex(en));
  assert.equal((await edit("tidy the spacing")).revision?.textEn, en);
});

test("refused dynamic conversation patches keep the text and its body image", () => {
  const question = { question_no: 5, text_en: "Evaluate.", image_datas: ["asset:sums.png"] };
  const patches = (text: string) => [{ path: "/text_en", operation: "set", value: text, reason: "" }, { path: "/image_datas", operation: "set", value: [], reason: "" }] as const;
  assert.equal(keepLatexPatches(question, [...patches(`Evaluate.\n${formula}`)]).changes.length, 2);
  assert.equal(keepLatexPatches(question, [...patches(`Work out.\n${formula}`)]).changes.length, 0);
});

test("an underlined space is the same blank as a row of underscores", () => {
  for (const blank of ["\\underline{\\qquad}", "\\underline{\\phantom{000}}", "\\underline{\\hspace{1cm}}"])
    assert.equal(ok("Fill in: 7 ____ 4 ____ 5 = 13", `Fill in: $7 \\; ${blank} \\; 4 \\; ${blank} \\; 5 = 13$`), true, blank);
  assert.equal(ok("Fill in: 7 ____ 4 = 28", "Fill in: $7 \\times 4 = 28$"), false);
  assert.equal(ok("Fill in: 7 ____ 4 = 28", "Fill in: $7 \\underline{5} 4 = 28$"), false);
});

test("bars, look-alike symbols and fraction brackets from a PDF are format", () => {
  for (const [original, updated] of [
    ["Find 𝑎̅𝑏̅ × 𝒃̅𝒂̅.", "Find $\\overline{ab} \\times \\overline{ba}$."],
    ["Find (m ⨁ 3) ⊖ 2.", "Find $(m \\oplus 3) \\ominus 2$."],
    ["In ∆ABC, AB = 3.", "In $\\triangle ABC$, $AB = 3$."],
    ["Evaluate [(1 + 2) − 3] / [4 + 5]", "Evaluate $\\frac{(1 + 2) - 3}{4 + 5}$"],
  ]) assert.equal(ok(original!, updated!), true, original);
  for (const [original, updated] of [
    ["Find 𝑎̅𝑏̅.", "Find $\\overline{ac}$."],
    ["Find 𝑎̅𝑏̅.", "Find $ab$."],
    ["Find m ⨁ 3.", "Find $m \\otimes 3$."],
    ["Evaluate [1 + 2] × 3", "Evaluate $(1 + 2) \\times 3$"],
  ]) assert.equal(ok(original!, updated!), false, original);
});
