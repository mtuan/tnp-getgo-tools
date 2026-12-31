import assert from "node:assert/strict";
import test from "node:test";
import { missingStaticReviewFields, staticReviewAnswerIssues } from "../src/features/topics/domain/static-review-missing-content";

test("reports each missing prompt or explanation, including on already reviewed questions", () => {
  assert.deepEqual(missingStaticReviewFields({
    question_no: 24,
    reviewStages: { static: true, dynamic: false },
    text_en: "How many?",
    text_vn: ["", "  "],
    explanation: { en: "\n", images: ["asset:figure.png"] },
  }, ["en", "vi"]), ["explanationEn", "textVi", "explanationVi"]);
});

test("accepts multiline prompts and checks only the quiz's supported languages", () => {
  const record = { question_no: 1, text_en: ["", "How many?"], explanation: { en: "Count them." } };
  assert.deepEqual(missingStaticReviewFields(record, ["en"]), []);
  assert.deepEqual(missingStaticReviewFields(record, ["vi"]), ["textVi", "explanationVi"]);
});

test("context questions require their supported prompts but no answer or explanation", () => {
  const context = { question_no: 21.5, kind: "context" as const, text_en: "Shared rules", text_vn: "Luật chơi chung", answer: {} };
  assert.deepEqual(missingStaticReviewFields(context, ["en", "vi"]), []);
  assert.deepEqual(staticReviewAnswerIssues(context), { invalidAnswer: false, emptyChoices: [] });
  assert.deepEqual(missingStaticReviewFields({ ...context, text_vn: "" }, ["en", "vi"]), ["textVi"]);
});

test("a question printed only as a picture needs explanations but no text", () => {
  const picture = { question_no: 2, text_en: "", image_datas: ["asset:steps.png"], explanation: { en: "It is 35.", vi: "Là 35." } };
  assert.deepEqual(missingStaticReviewFields(picture, ["en", "vi"]), []);
  assert.deepEqual(missingStaticReviewFields({ ...picture, explanation: {} }, ["en", "vi"]), ["explanationEn", "explanationVi"]);
  assert.deepEqual(missingStaticReviewFields({ ...picture, text_en: "How many?" }, ["en", "vi"]), ["textVi"]);
  assert.deepEqual(missingStaticReviewFields({ ...picture, image_datas: [] }, ["en", "vi"]), ["textEn", "textVi"]);
});

test("detects an unset or invalid answer and blank choices", () => {
  for (const correct of ["", "C"]) {
    const answer = { type: "text_choice", correct, choices: { A: "20", B: " " } };
    assert.deepEqual(staticReviewAnswerIssues({ question_no: 10, answer }), {
      invalidAnswer: true, emptyChoices: ["B"],
    });
  }
});

test("accepts image choices and zero as a numeric answer", () => {
  const answer = { type: "image_choice", correct: "A", choices: { A: "asset:figure.png", B: "asset:other.png" } };
  assert.deepEqual(staticReviewAnswerIssues({ question_no: 1, answer }), {
    invalidAnswer: false, emptyChoices: [],
  });
  assert.equal(staticReviewAnswerIssues({ question_no: 2, answer: { type: "input", correct: 0 } }).invalidAnswer, false);
});
