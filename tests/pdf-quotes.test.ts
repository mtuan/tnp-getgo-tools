import assert from "node:assert/strict";
import test from "node:test";
import { normalizeQuestionDraft } from "../src/features/quiz-editor/domain/normalize-question.js";
import { restorePdfQuotes } from "../src/shared/domain/pdf-quotes.js";

test("quotes that a PDF stored as ‚ and ‛ become “ and ”", () => {
  assert.equal(restorePdfQuotes("lines with ‚$+$‛ and ‚ $-$‛ to"), "lines with “$+$” and “ $-$” to");
  assert.equal(restorePdfQuotes("asked: ‚Is it 892?‛ John: ‚No.‛"), "asked: “Is it 892?” John: “No.”");
});

test("real quotes, commas and a mark without its partner stay", () => {
  for (const kept of ["a „+“ and ‚yes‘", "“+” and ‘x’", "1, 2, 3", "one ‚ alone", "5‛"]) assert.equal(restorePdfQuotes(kept), kept);
});

test("Normalize, which also runs after a PDF import, restores them", () => {
  const draft = normalizeQuestionDraft({ question_no: 13, text_en: "Use ‚$+$‛.", text_vn: "Dùng ‚$+$‛.", answer: { type: "multiple", choices: { A: "‚1‛", B: "2" }, correct: "A" } });
  assert.equal(draft.text_en, "Use “$+$”.");
  assert.equal(draft.text_vn, "Dùng “$+$”.");
  assert.equal((draft.answer as { choices: Record<string, string> }).choices.A, "“1”");
});

test("the < that a PDF stored for the … at the end of a sequence becomes …", () => {
  assert.equal(restorePdfQuotes("Find it.\n12、21、30、<"), "Find it.\n12、21、30、…");
  assert.equal(restorePdfQuotes("28 、 38 、 __ 、<.\nNext"), "28 、 38 、 __ 、….\nNext");
  assert.equal(restorePdfQuotes("△ □ ○ △ □ <"), "△ □ ○ △ □ …");
  assert.equal(restorePdfQuotes("$2,\\; 3,\\; 5,\\; <$"), "$2,\\; 3,\\; 5,\\; \\ldots$");
});

test("a real less-than sign stays", () => {
  for (const kept of ["<", "The answer is <.", "Fill in >, <", "a) =; b) <; c) >; d) <", "The answer is <, =, <", "$4 < 8$", "Compare 5 <", "1, 2, 3 < x"]) assert.equal(restorePdfQuotes(kept), kept);
});
