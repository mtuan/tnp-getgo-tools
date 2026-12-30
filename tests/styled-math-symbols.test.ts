import assert from "node:assert/strict";
import test from "node:test";
import { questionService } from "../src/features/quiz-editor/components/question-service.js";
import { normalizeQuestionWithDynamic } from "../src/features/quiz-editor/domain/normalize-question-with-dynamic.js";
import { buildsStyledMathSymbols, hasStyledMathSymbols, plainMathSymbols, plainMathSymbolsInCode, withoutStyledMathCode } from "../src/shared/domain/styled-math-symbols.js";

test("styled letters, Greek and digits become normal characters", () => {
  assert.equal(plainMathSymbols("𝑨 𝒃 𝐴 𝑏 ℎ 𝐙 𝒜 ℬ 𝔄 𝗔 𝘢 𝙰 𝜋 𝜶 𝚫 𝟕∶𝟑 𝟬 𝟿"), "A b A b h Z A B A A a A π α Δ 7∶3 0 9");
  assert.equal(plainMathSymbols("$2\\times𝑎$, 𝟕𝟓 𝒄𝒎"), "$2\\times a$, 75 cm");
});

test("symbols whose style has a meaning stay", () => {
  for (const kept of ["ℝ ℕ ℤ 𝔸 𝟙", "ℜ ℑ ℓ ℘", "x² ½ ∠ Đáp án", "asset:𝑎.png"]) assert.equal(plainMathSymbols(kept), kept);
  // Every other character of the maths block is converted.
  for (let code = 0x1D400; code <= 0x1D7FF; code++) {
    const symbol = String.fromCodePoint(code);
    if (!/\p{Assigned}/u.test(symbol) || (code >= 0x1D538 && code <= 0x1D56B) || (code >= 0x1D7D8 && code <= 0x1D7E1)) continue;
    assert.ok(!hasStyledMathSymbols(plainMathSymbols(symbol)) && plainMathSymbols(symbol) !== symbol, code.toString(16));
  }
});

test("Normalize converts the static question and its dynamic code", async () => {
  const record = questionService.createDynamicDraft({
    question_no: 5, text_en: "Find 𝑨 if 𝑨 = 𝟕.", text_vn: "Tìm 𝐴 nếu 𝐴 = 7.",
    answer: { type: "multiple", choices: { A: "𝟕", B: "8" }, correct: "A" },
    explanation: { en: "𝑨 is 𝟕.", vi: "𝐴 là 7.", images: [] },
  });
  assert.ok(hasStyledMathSymbols(record.advancedDynamic));
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  assert.equal(draft.text_en, "Find A if A = 7.");
  assert.equal(draft.text_vn, "Tìm A nếu A = 7.");
  assert.equal((draft.answer as { choices: { A: string } }).choices.A, "7");
  assert.ok(!hasStyledMathSymbols({ ...draft }));
  assert.equal((await questionService.generateDynamic(draft, true, "")).question.text_en, "Find A if A = 7.");
});

test("code that builds styled characters builds normal ones", async () => {
  assert.equal(plainMathSymbolsInCode("'\\u{1D468} \\ud835\\udfd5 \\n𝐴 \\\\times𝑎' + String.fromCodePoint(120782 + n) + (0x1d434 + i) + 0x1d7d8 + 120782"),
    "'A 7 \\nA \\\\times a' + String.fromCodePoint(0x30 + n) + (0x41 + i) + 0x1d7d8 + 120782");
  const record = {
    question_no: 2, text_en: "Find 10 • 6 for 𝑨.", text_vn: "Tính 10 • 6.",
    answer: { type: "multiple", choices: { A: "16", B: "17" }, correct: "A" }, authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "() => ({ target: QB.rnd.int(9, 12) })", originParamsTs: "{ target: 10 }",
      questionGeneratorTs: `({ target }: { target: number }) => {
        const bold = (value: number) => String(value).replace(/\\d/g, (digit) => String.fromCodePoint(0x1d7ce + Number(digit)))
        return { question_no: 2, text_en: QB.fmt\`Find \${bold(target)} • \${bold(6)} for 𝑨.\`, text_vn: QB.fmt\`Tính \${target} • 6.\`,
          answer: QB.answer.fixedChoice(String(target + 6), [String(target + 6), String(target + 7)]) }
      }`,
      explanationGeneratorTs: "({ target }: { target: number }) => ({ en: QB.fmt`${target} + 6`, vi: QB.fmt`${target} + 6` })",
    },
  } as unknown as Parameters<typeof normalizeQuestionWithDynamic>[0];
  assert.match((await questionService.generateDynamic(record, true, "")).question.text_en, /𝟏𝟎 • 𝟔/u);
  const { draft, dynamicNeedsReview } = await normalizeQuestionWithDynamic(record, "");
  assert.equal(dynamicNeedsReview, false);
  assert.equal((await questionService.generateDynamic(draft, true, "")).question.text_en, "Find 10 • 6 for A.");
  assert.match((await questionService.generateDynamic(draft, false, "")).question.text_en, /^Find \d+ • 6 for A\.$/);
});

test("helpers that only restyle characters are removed", () => {
  const code = (body: string) => withoutStyledMathCode(body);
  assert.equal(code("  const bold = (value: number) =>\n    String(value).replace(/\\d/g, (digit) =>\n      String.fromCodePoint(0x1d7ce + Number(digit)),\n    )\n  const boldTarget = bold(target)\n  return `${boldTarget} • ${bold(count)} 𝒏`\n"),
    "  return `${target} • ${count} n`\n");
  assert.equal(code("const boldArea = [...String(area)]\n    .map((digit) => String.fromCodePoint(0x1d7ce + Number(digit)))\n    .join('')\nreturn `${boldArea} 𝒄𝒎²`"), "return `${area} cm²`");
  assert.equal(code("// Italic letters (U+1D434 is italic A).\nconst italic = (index: number) => String.fromCodePoint(0x1d434 + index)\nitalic(2)"),
    "const letterAt = (index: number) => String.fromCodePoint(0x41 + index)\nletterAt(2)");
  const kept = "const label = String(count)\nString.fromCharCode(65 + index) + `${label}`";
  assert.equal(code(kept), kept);
  assert.ok(!buildsStyledMathSymbols(kept) && buildsStyledMathSymbols("String.fromCodePoint(0x1D7CE + n)"));
});
