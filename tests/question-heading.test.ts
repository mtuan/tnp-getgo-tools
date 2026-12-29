import assert from "node:assert/strict";
import test from "node:test";
import { questionMarksNote } from "../src/features/quiz-editor/components/question-marks-note";

test("a question's number is followed by its own marks, as in the GetGo app", () => {
  assert.equal(questionMarksNote({ marks: 4 }, "vi"), " (4 điểm)");
  assert.equal(questionMarksNote({ marks: 1 }, "en"), " (1 point)");
  assert.equal(questionMarksNote({ category: "3-point problems" }, "en"), " (3 points)");
  assert.equal(questionMarksNote({ category: "Logic" }, "vi"), "");
  assert.equal(questionMarksNote({ marks: 4, answer: { type: "image" } }, "vi"), " (câu vẽ hình không được tính điểm)");
  assert.equal(questionMarksNote({ answer: { type: "image" } }, "en"), " (drawing questions are not graded)");
});
