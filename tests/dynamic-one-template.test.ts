import assert from "node:assert/strict";
import test from "node:test";
import { oneTemplateDefects } from "../src/features/quiz-editor/domain/dynamic-one-template.js";
import { withoutOptionVietnamese } from "../src/features/quiz-editor/domain/vietnamese-choices-dynamic.js";

const originParamsTs = "{ first: 1, second: 3, count: 40 }";

test("question code that gives the original version its own output is reported", () => {
  const defects = (questionGeneratorTs: string) => oneTemplateDefects({ questionGeneratorTs, originParamsTs }).length;
  assert.equal(defects("({ first, second, count }) => { if (first === 1 && second === 3 && count === 40) { return 1 } return 2 }"), 1);
  assert.equal(defects("({ nick }) => ({ text: nick.vi.name === 'Nick' ? 'cậu' : nick.vi.subject })"), 1);
  assert.equal(defects("({ count }) => ({ answer: count === 40 ? QB.answer.fixedChoice('A', [1]) : QB.answer.choice(1, [2]) })"), 1);
  assert.equal(defects("({ first }) => ({ text: first === 1 ? 'is' : 'are' })"), 0);
});

test("Vietnamese option texts belong in the question code, not the parameters", () => {
  const code = "() => ({ day: QB.i18n.name('An', 'An'), answer: QB.answer.choice(1, [2], { fixed: true, otherChoice: 'None', otherChoiceVi: 'Không có' }) })";
  assert.equal(oneTemplateDefects({ paramsGeneratorTs: code }).length, 1);
  const clean = withoutOptionVietnamese(code);
  assert.equal(clean, "() => ({ day: QB.i18n.name('An', 'An'), answer: QB.answer.choice(1, [2], { fixed: true, otherChoice: 'None' }) })");
  assert.equal(oneTemplateDefects({ paramsGeneratorTs: clean }).length, 0);
  assert.equal(withoutOptionVietnamese("({ answer: QB.answer.extend(QB.answer.choice(1, [2]), { vi: { a: 'b' } }) })"), "({ answer: QB.answer.choice(1, [2]) })");
});
