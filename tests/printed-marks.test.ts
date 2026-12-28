import assert from "node:assert/strict";
import test from "node:test";
import { contentV2QuestionSchema, sanitizeContentV2Question } from "../src/features/topics/domain/content-v2.js";
import { codeWithoutSavedMarks, splitPrintedMarks, withoutSavedMarks } from "../src/features/topics/domain/printed-marks.js";
import { pdfTranscriptionMatches } from "../src/features/ai/main/pdf-import-tolerance.js";

test("printed marks move out of the text in both languages", () => {
  assert.deepEqual(splitPrintedMarks({ en: "What are the missing numbers? (5 marks) \n$1, 3$", vi: "Các số còn thiếu? (5 điểm) \n$1, 3$" }),
    { text: { en: "What are the missing numbers?\n$1, 3$", vi: "Các số còn thiếu?\n$1, 3$" }, marks: 5 });
  assert.deepEqual(splitPrintedMarks({ en: "What is the sum?\n(5 marks)" }), { text: { en: "What is the sum?" }, marks: 5 });
  assert.deepEqual(splitPrintedMarks({ en: "( ) + 9 - 8 = 17 (1.5 points)" }), { text: { en: "( ) + 9 - 8 = 17" }, marks: 1.5 });
});

test("points that belong to the problem or to one part stay in the text", () => {
  for (const en of ["No label", "A goal (3 points) beats a miss. Who won?", "Red (5 points), blue (3 points)", "Find x.\na) x + 1 = 2 (1 point)"])
    assert.equal(splitPrintedMarks({ en }), undefined);
  assert.equal(splitPrintedMarks({ en: "Which? (5 marks)", vi: "Số nào? (3 điểm)" }), undefined);
});

test("a question without its marks label still matches the PDF, and saving and publishing keep the marks", () => {
  assert.equal(pdfTranscriptionMatches("Fill in.\n8 + _ < 64", ["1", "2"], "17 Fill in. (5 marks) \n8 + _ < 64\nA) 1\nB) 2", 17), true);
  const question = contentV2QuestionSchema.parse({ schemaVersion: 2, id: "q1", order: 0, status: "pending", type: "competition-question",
    text: { en: "Which?" }, assets: [], answer: { type: "input", correct: "1" }, marks: 5 });
  assert.equal((question as { marks?: number }).marks, 5);
  // Published: the exam result counts a question's points from its marks.
  assert.equal(sanitizeContentV2Question(question).marks, 5);
});

test("a stale draft cannot put saved marks back into the text or the dynamic code", () => {
  assert.deepEqual(withoutSavedMarks({ en: "Which? (5 marks)", vi: "Số nào? (5 điểm)" }, 5), { en: "Which?", vi: "Số nào?" });
  assert.deepEqual(withoutSavedMarks({ en: "Which? (5 marks)" }, undefined), { en: "Which? (5 marks)" });
  assert.equal(codeWithoutSavedMarks("text_en: a ? 'Greatest? (5 marks)' : `Least? (5 marks)\n${x}`", 5), "text_en: a ? 'Greatest?' : `Least?\n${x}`");
  assert.equal(codeWithoutSavedMarks("'A goal (5 points) beats a miss (3 points)'", 5), "'A goal (5 points) beats a miss (3 points)'");
});
