import assert from "node:assert/strict";
import test from "node:test";
import {
  questionContentDifferences,
  questionContentMatchResult,
  questionContentMatches,
  normalizedRawRenderedText,
  type ComparableQuestion,
} from "../src/features/quiz-editor/domain/question-comparison";
import { questionTextDiff } from "../src/features/quiz-editor/domain/question-text-diff";

const baseQuestion: ComparableQuestion = {
  text_en: "Find the answer.\n",
  text_vn: "Tìm đáp án.",
  image_datas: ["asset:question-17.png?width=100&height=80"],
  answer: {
    type: "text_choice",
    correct: "B",
    choices: { A: 1, B: 2, C: "None of the above" },
    otherChoiceKey: "C",
  },
};

const identity = (_answer: object, value: unknown) => value;

test("question text diff classifies additions, updates, and deletions", () => {
  assert.deepEqual(
    questionTextDiff("A bright cat", "A cat")
      .filter(part => part.kind !== "equal")
      .map(part => ({ kind: part.kind, value: part.value, change: part.change })),
    [{ kind: "dynamic", value: "bright ", change: "added" }],
  );
  assert.deepEqual(
    questionTextDiff("A dog", "A cat")
      .filter(part => part.kind !== "equal")
      .map(part => part.change),
    ["updated", "updated"],
  );
  assert.deepEqual(
    questionTextDiff("A cat", "A bright cat")
      .filter(part => part.kind !== "equal")
      .map(part => ({ kind: part.kind, value: part.value, change: part.change })),
    [{ kind: "static", value: "bright ", change: "deleted" }],
  );
});

test("question text diff supports before-to-after history direction", () => {
  assert.deepEqual(
    questionTextDiff("Before", "After", "static")
      .filter(part => part.kind !== "equal")
      .map(part => part.change),
    ["updated", "updated"],
  );
  assert.deepEqual(
    questionTextDiff("A cat", "A bright cat", "static")
      .filter(part => part.kind !== "equal")
      .map(part => part.change),
    ["added"],
  );
});

test("question comparison detects a different explanation even when everything else matches", () => {
  const staticQuestion: ComparableQuestion = {
    ...baseQuestion,
    explanation: { en: "A static explanation." },
    answer: { ...baseQuestion.answer, type: "choice" },
  };
  const dynamicQuestion: ComparableQuestion = {
    ...baseQuestion,
    explanation: { en: "A different generated explanation." },
    answer: { ...baseQuestion.answer, fixed: true },
  };
  assert.equal(questionContentMatches(dynamicQuestion, staticQuestion, identity), false);
  assert.deepEqual(questionContentDifferences(dynamicQuestion, staticQuestion, identity).map(({ path }) => path), ["explanation.en"]);
});

test("question comparison detects image label changes", () => {
  const labelled = {
    ...baseQuestion,
    image_datas: ["asset:question-17.png?label=Figure+1"],
  };
  const unlabelled = {
    ...baseQuestion,
    image_datas: ["asset:question-17.png"],
  };
  assert.equal(questionContentMatches(labelled, unlabelled, identity), false);
});

test("question comparison detects trailing spaces before line breaks", () => {
  const dynamicQuestion: ComparableQuestion = {
    ...baseQuestion,
    text_en: "First line.\nSecond line.",
  };
  const staticQuestion: ComparableQuestion = {
    ...baseQuestion,
    text_en: "First line.  \nSecond line. \t\n",
  };
  assert.equal(questionContentMatches(dynamicQuestion, staticQuestion, identity), false);
  assert.deepEqual(
    questionContentDifferences(dynamicQuestion, staticQuestion, identity),
    [{ path: "text_en", dynamicValue: dynamicQuestion.text_en, staticValue: staticQuestion.text_en }],
  );
});

test("choice comparison uses displayed units and preserves catch-all wording", () => {
  const dynamic = { ...baseQuestion, answer: { ...baseQuestion.answer, unit: "km" } };
  const equivalent = {
    ...baseQuestion,
    answer: { ...baseQuestion.answer, choices: { A: "1 km", B: "2 km", C: "None of the above" } },
  };
  assert.equal(questionContentMatches(dynamic, equivalent, identity), true);
  assert.deepEqual(questionContentDifferences(dynamic, equivalent, identity), []);
  assert.deepEqual(questionContentDifferences(
    { ...dynamic, answer: { ...dynamic.answer, unit: "m" } }, equivalent, identity,
  ), [
    { path: "answer.choices.A", dynamicValue: "1 m", staticValue: "1 km" },
    { path: "answer.choices.B", dynamicValue: "2 m", staticValue: "2 km" },
  ]);
});

test("question comparison detects changed question content", () => {
  const changed: ComparableQuestion = {
    ...baseQuestion,
    answer: {
      ...baseQuestion.answer,
      choices: { ...baseQuestion.answer.choices, B: 3 },
    },
  };
  assert.equal(questionContentMatches(changed, baseQuestion, identity), false);
});

test("question comparison reports exact rendered field differences", () => {
  const changed: ComparableQuestion = {
    ...baseQuestion,
    text_en: "A different question.",
    image_datas: ["asset:replacement.png?width=200"],
    answer: {
      ...baseQuestion.answer,
      correct: "A",
      choices: { ...baseQuestion.answer.choices, B: 3 },
    },
  };
  assert.deepEqual(
    questionContentDifferences(changed, baseQuestion, identity),
    [
      { path: "answer.choices.B", dynamicValue: "3", staticValue: "2" },
      { path: "answer.correct", dynamicValue: "A", staticValue: "B" },
      {
        path: "images",
        dynamicValue: ["asset:replacement.png?width=200"],
        staticValue: ["asset:question-17.png?width=100&height=80"],
      },
      {
        path: "text_en",
        dynamicValue: "A different question.",
        staticValue: "Find the answer.\n",
      },
    ],
  );
});

test("question comparison reports a partial localized match", () => {
  const englishOnly = {
    ...baseQuestion,
    text_vn: "Một câu hỏi khác.",
  };
  assert.deepEqual(
    questionContentMatchResult(englishOnly, baseQuestion, identity),
    { english: true, vietnamese: false },
  );
  assert.equal(questionContentMatches(englishOnly, baseQuestion, identity), false);
});

test("question comparison detects a dynamic translation unavailable in static content", () => {
  const staticEnglishOnly: ComparableQuestion = {
    ...baseQuestion,
    text_vn: undefined,
  };
  assert.deepEqual(
    questionContentMatchResult(baseQuestion, staticEnglishOnly, identity),
    { english: true, vietnamese: false, presentationOnly: true },
  );
  assert.deepEqual(
    questionContentDifferences(baseQuestion, staticEnglishOnly, identity),
    [{ path: "text_vn", dynamicValue: baseQuestion.text_vn, staticValue: "" }],
  );
});

test("an English mismatch is not a partial match when static Vietnamese is unavailable", () => {
  const staticEnglishOnly: ComparableQuestion = {
    ...baseQuestion,
    text_en: "Tom has to paint a 46m long fence.",
    text_vn: undefined,
  };
  const dynamicBilingual: ComparableQuestion = {
    ...baseQuestion,
    text_en: "Tom has to paint a 49m long fence.",
  };
  assert.deepEqual(
    questionContentMatchResult(dynamicBilingual, staticEnglishOnly, identity),
    { english: false, vietnamese: false },
  );
  assert.equal(questionContentMatches(dynamicBilingual, staticEnglishOnly, identity), false);
});

test("latex presentation-only changes are a partial raw-render match", () => {
  const numeral = (value: string) => `#math:${JSON.stringify({ latex: `\\overline{${value}}`, inline: true })}#`;
  const staticQuestion: ComparableQuestion = {
    ...baseQuestion,
    text_en: "It is known that ab is a 2-digit number. The number ab1 follows it.",
    text_vn: undefined,
  };
  const dynamicQuestion: ComparableQuestion = {
    ...baseQuestion,
    text_en: `It is known that ${numeral("ab")} is a 2-digit number. The number ${numeral("ab1")} follows it.`,
  };
  assert.equal(normalizedRawRenderedText(dynamicQuestion.text_en), staticQuestion.text_en);
  assert.deepEqual(
    questionContentMatchResult(dynamicQuestion, staticQuestion, identity),
    { english: false, vietnamese: false, presentationOnly: true },
  );
  assert.equal(questionContentMatches(dynamicQuestion, staticQuestion, identity), false);
});

test("localized matches require the shared answer and media to match", () => {
  const changedAnswer = {
    ...baseQuestion,
    answer: {
      ...baseQuestion.answer,
      correct: "A",
    },
  };
  assert.deepEqual(
    questionContentMatchResult(changedAnswer, baseQuestion, identity),
    { english: false, vietnamese: false },
  );
});

test("question comparison applies the displayed choice formatter", () => {
  const dynamicQuestion: ComparableQuestion = {
    ...baseQuestion,
    answer: { ...baseQuestion.answer, choices: { A: 1, B: 2, C: "None of the above" } },
  };
  const staticQuestion: ComparableQuestion = {
    ...baseQuestion,
    answer: { ...baseQuestion.answer, choices: { A: "$1", B: "$2", C: "None of the above" } },
  };
  const currency = (answer: object, value: unknown) =>
    answer === dynamicQuestion.answer && typeof value === "number" ? `$${value}` : value;
  assert.equal(questionContentMatches(dynamicQuestion, staticQuestion, currency), true);
});

test("question comparison treats rendered numeric and text answers as equal", () => {
  const dynamicQuestion: ComparableQuestion = {
    ...baseQuestion,
    answer: {
      type: "numeric",
      correct: 225,
      inputType: "number",
      solutionRequired: true,
    },
  };
  const staticQuestion: ComparableQuestion = {
    ...baseQuestion,
    answer: {
      type: "input",
      correct: "225",
      solutionRequired: true,
    },
  };
  assert.equal(questionContentMatches(dynamicQuestion, staticQuestion, identity), true);
});
