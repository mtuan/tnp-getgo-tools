import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canonicalQuestionJson,
  hashPublishedQuestions,
  sanitizePublishedQuestion,
} from "../src/features/topics/domain/publishing.js";
import { recordPublishedHash } from "../src/features/topics/repository/quiz-publishing.js";
import { loadContentV2Assets } from "../src/features/topics/repository/content-v2-repository.js";
import { contentV2QuizBuilderApiVersion, createContentV2QuizPublishPreview, createContentV2TopicPublishPreview, createMarketplaceTopicPublishData } from "../src/features/topics/main/firestore-publishing.js";
import { marketplaceTopicPublishContractVersion } from "../src/features/topics/domain/content-v2.js";
import { currentQuizBuilderApiVersion } from "../src/shared/domain/models.js";
import {
  contentV2PublishedItems,
  diffContentV2PublishedItems,
} from "../src/features/topics/domain/content-v2-publish-state.js";

test("content v2 quiz assets publish to quiz-scoped Storage paths", () => {
  const preview = createContentV2QuizPublishPreview(
    "kid-learning",
    {
      schemaVersion: 2,
      id: "english-alphabet",
      topicId: "kid-learning",
      type: "alphabet",
      title: "English Alphabet",
      description: "",
      sharedCode: "const sharedLetter = 'A';",
      status: "reviewed",
      order: 0,
      language: "en",
      marketplace: { preview: true },
    },
    "free",
    [],
    {},
    [
      {
        reference: "asset:book.png",
        sourcePath: "/local/book.png",
        contentHash: "a".repeat(64),
        mimeType: "image/png",
        data: new Uint8Array(),
      },
    ],
    "b".repeat(64),
  );

  assert.equal(
    preview.firebaseStorage.uploads[0]?.destinationPath,
    "getgo-content-v2/topics/kid-learning/quizzes/english-alphabet/assets/book.png",
  );
  assert.equal(
    preview.firebaseStorage.uploads[0]?.localSourcePath,
    "/local/book.png",
  );
  assert.equal("assetIds" in preview.firestore.quizDocument.data, false);
  assert.equal("questionIds" in preview.firestore.quizDocument.data, false);
  assert.equal("resourceIds" in preview.firestore.quizDocument.data, false);
  assert.equal("assetDocuments" in preview.firestore, false);
  assert.equal("sharedCode" in preview.firestore.quizDocument.data, false);
  assert.match(
    String(preview.firestore.quizDocument.data.compiledSharedJs),
    /const QS = .*sharedLetter/s,
  );
  assert.equal(preview.firestore.quizDocument.data.access, "free");
  assert.equal(preview.firestore.marketplaceQuizDocument.data.access, "free");
  assert.equal(preview.firestore.marketplaceQuizDocument.data.questionCount, 0);
  assert.equal("supportsDynamic" in preview.firestore.marketplaceQuizDocument.data, false);
  assert.equal("supportsDynamic" in preview.firestore.quizDocument.data, false);
  assert.equal(
    preview.firestore.quizDocument.data.quizBuilderApiVersion,
    currentQuizBuilderApiVersion,
  );
  assert.equal(
    preview.firestore.marketplaceQuizDocument.data.quizBuilderApiVersion,
    currentQuizBuilderApiVersion,
  );
  assert.equal(
    (preview.firestore.marketplaceQuizDocument.data.marketplace as { preview?: boolean }).preview,
    true,
  );
  assert.equal("sharedCode" in preview.firestore.marketplaceQuizDocument.data, false);
  assert.equal("questionsCode" in preview.firestore.marketplaceQuizDocument.data, false);

  const first = contentV2PublishedItems(preview);
  assert.equal(diffContentV2PublishedItems(undefined, first).changed.size, 3);
  assert.equal(diffContentV2PublishedItems(first, first).changed.size, 0);
  const withoutAsset = contentV2PublishedItems({
    ...preview,
    firebaseStorage: { uploads: [] },
  });
  const removed = diffContentV2PublishedItems(first, withoutAsset).removed;
  assert.deepEqual(removed, [
    {
      kind: "storage-object",
      path: "getgo-content-v2/topics/kid-learning/quizzes/english-alphabet/assets/book.png",
      hash: "a".repeat(64),
    },
  ]);
});

test("content v2 topic publishing records the QuizBuilder API version", () => {
  const preview = createContentV2TopicPublishPreview({
    schemaVersion: 2,
    id: "mathematics",
    type: "competition",
    title: "Mathematics",
    description: "",
    subjects: ["mathematics"],
    grades: [3],
    status: "reviewed",
    order: 0,
    subject: "mathematics",
    rounds: [],
    gradeGroups: [],
  }, "a".repeat(64), ["quiz-1"]);
  assert.equal(
    preview.firestore.topicDocument.data.quizBuilderApiVersion,
    currentQuizBuilderApiVersion,
  );
});

test("marketplace topic publishing uses the canonical searchable payload", () => {
  const data = createMarketplaceTopicPublishData({
    schemaVersion: 2,
    id: "mathematics-grade-3",
    type: "competition",
    title: "Mathematics Grade 3",
    description: "Grade 3 mathematics",
    subjects: ["mathematics"],
    grades: [3],
    status: "reviewed",
    order: 4,
    subject: "mathematics",
    rounds: [],
    gradeGroups: [],
    marketplace: { state: "listed", tags: ["Maths"] },
  }, "a".repeat(64), "2026-10-10T00:00:00.000Z", 5, 2);

  assert.equal(data.publishContractVersion, marketplaceTopicPublishContractVersion);
  assert.equal(data.order, 4);
  assert.equal(data.quizCount, 5);
  assert.equal(data.freeQuizCount, 2);
  assert.equal(data.hasFreeQuiz, true);
  assert.deepEqual(data.grades, [3]);
  assert.ok((data.browseKeys as string[]).includes("public|g:3"));
  assert.ok((data.searchPrefixes as string[]).includes("math"));
  assert.deepEqual(data.filterKeys, []);
});

test("paid topic publishing requires a checkout-compatible price", () => {
  const paidTopic = {
    schemaVersion: 2 as const,
    id: "exclusive-mathematics",
    type: "competition" as const,
    title: "Exclusive Mathematics",
    description: "",
    subjects: ["mathematics"],
    grades: [3],
    status: "reviewed" as const,
    order: 0,
    subject: "mathematics",
    rounds: [],
    gradeGroups: [],
    marketplace: { pricing: { type: "paid" as const, amount: 0, currency: "VND" } },
  };
  assert.throws(
    () => createMarketplaceTopicPublishData(paidTopic, "a".repeat(64)),
    /must have a positive whole-number price/,
  );
  assert.doesNotThrow(() => createMarketplaceTopicPublishData({
    ...paidTopic,
    marketplace: { pricing: { type: "paid", amount: 99000, currency: "VND" } },
  }, "a".repeat(64)));
});

test("paid quiz publishing requires a paid containing topic", () => {
  const quiz = {
    schemaVersion: 2 as const,
    id: "exclusive-quiz",
    topicId: "mathematics",
    type: "competition-paper" as const,
    title: "Exclusive Quiz",
    description: "",
    sharedCode: "",
    status: "reviewed" as const,
    order: 0,
    grade: "3",
    round: "main",
    year: "2026",
    marketplace: { pricing: { type: "paid" as const, currency: "VND" } },
  };
  assert.throws(
    () => createContentV2QuizPublishPreview(
      "mathematics", quiz, "free", [], {}, [], "b".repeat(64),
    ),
    /must belong to an Exclusive topic because purchases are topic-level/,
  );
  assert.doesNotThrow(() => createContentV2QuizPublishPreview(
    "mathematics", quiz, "paid", [], {}, [], "b".repeat(64),
  ));
});

test("topic-owned assets are not assigned to a quiz publish state", async () => {
  const repository = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-topic-assets-"));
  const topicAssets = path.join(repository, "content-v2", "topics", "kid-learning", "assets", "icons");
  await fs.mkdir(topicAssets, { recursive: true });
  await fs.writeFile(path.join(topicAssets, "topic-icon.png"), new Uint8Array([1, 2, 3]));
  const topic = { icon: "asset:icons/topic-icon.png" };

  assert.equal((await loadContentV2Assets(repository, "kid-learning", "english-alphabet", { quiz: {} })).length, 0);
  assert.equal((await loadContentV2Assets(repository, "kid-learning", undefined, { topic })).length, 1);
});

const dynamic = {
  paramsGeneratorTs: "() => ({ value: QB.rnd.int(1, 9) })",
  questionGeneratorTs:
    "({ value }) => ({ question_no: 1, text_en: `${value}`, answer: { type: 'input', correct: `${value}` } })",
  originParamsTs: "{ value: 4 }",
  explanationGeneratorTs: "({ value }) => ({ en: `${value}`, vi: `${value}` })",
  draftSourceTs: "must not be published",
};

test("publishing rejects advanced dynamic questions without compiled JavaScript", () => {
  assert.throws(
    () => createContentV2QuizPublishPreview(
      "competition",
      {
        schemaVersion: 2,
        id: "quiz-1",
        topicId: "competition",
        type: "competition-paper",
        title: "Quiz 1",
        description: "",
        sharedCode: "",
        status: "reviewed",
        order: 0,
        grade: "1",
        round: "main",
        year: "2026",
      },
      "free",
      [{
        schemaVersion: 2,
        id: "q1",
        order: 0,
        status: "reviewed",
        type: "competition-question",
        text: { en: "Value?" },
        assets: [],
        answer: { type: "input", correct: "4" },
        authoringMode: "advanced-dynamic",
        dynamic,
      }],
      {},
      [],
      "b".repeat(64),
    ),
    /Topic competition · Quiz “Quiz 1” \(quiz-1\) · Question q1: dynamic\.compiledJs is missing/,
  );
});

test("content v2 publishing marks quizzes that support dynamic questions", () => {
  const preview = createContentV2QuizPublishPreview(
    "competition",
    {
      schemaVersion: 2,
      id: "quiz-1",
      topicId: "competition",
      type: "competition-paper",
      title: "Quiz 1",
      description: "",
      sharedCode: "",
      status: "reviewed",
      order: 0,
      grade: "1",
      round: "main",
      year: "2026",
    },
    "free",
    [{
      schemaVersion: 2,
      id: "q1",
      order: 0,
      status: "reviewed",
      type: "competition-question",
      text: { en: "Value?" },
      assets: [],
      answer: { type: "input", correct: "4" },
      authoringMode: "advanced-dynamic",
      dynamic: { ...dynamic, compiledJs: "return 4;" },
    }],
    {},
    [],
    "b".repeat(64),
  );

  assert.equal(preview.firestore.marketplaceQuizDocument.data.supportsDynamic, true);
  assert.equal(preview.firestore.marketplaceQuizDocument.data.dynamic, true);
  assert.equal(preview.firestore.quizDocument.data.supportsDynamic, true);
  assert.equal(preview.firestore.quizDocument.data.dynamic, true);
});

test("content v2 quiz version follows the newest compiled question", () => {
  const quiz = {
    schemaVersion: 2 as const,
    id: "quiz-1",
    topicId: "competition",
    type: "competition-paper" as const,
    title: "Quiz 1",
    description: "",
    sharedCode: "",
    status: "reviewed" as const,
    order: 0,
    supportedLanguages: ["en" as const],
    grade: "1",
    round: "main",
    year: "2026",
  };
  const question = {
    schemaVersion: 2 as const,
    id: "q1",
    order: 0,
    status: "reviewed" as const,
    type: "competition-question" as const,
    text: { en: "Value?" },
    assets: [],
    answer: { type: "input", correct: "4" },
    authoringMode: "advanced-dynamic" as const,
    dynamic: {
      ...dynamic,
      compiledJs: "return 4;",
      quizBuilderApiVersion: 4,
    },
  };
  assert.equal(contentV2QuizBuilderApiVersion(quiz, [question]), 4);
});

test("publishes only allowlisted runtime question fields and dynamic fragments", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    category: "Arithmetic",
    text_en: "Value?",
    text_vn: "Giá trị?",
    answer: { type: "input", correct: "4" },
    explanation: { en: "Four.", vi: "Bốn." },
    advancedDynamic: dynamic,
    verified: true,
    aiResponse: { proposal: dynamic, generatedAt: "now" } as never,
    aiFixHistory: [{ generatedAt: "now" }] as never,
    samples: [{ value: 8 }],
  });
  assert.deepEqual(Object.keys(question).sort(), [
    "answer",
    "category",
    "dynamic",
    "explanation",
    "question_no",
    "text_en",
    "text_vn",
  ]);
  assert.deepEqual(Object.keys(question.dynamic!).sort(), [
    "explanationGeneratorTs",
    "originParamsTs",
    "paramsGeneratorTs",
    "questionGeneratorTs",
  ]);
  assert.equal(JSON.stringify(question).includes("draftSourceTs"), false);
  assert.equal(JSON.stringify(question).includes("aiResponse"), false);
  assert.equal(JSON.stringify(question).includes("verified"), false);
  assert.equal(JSON.stringify(question).includes("samples"), false);
});

test("publishing rejects answer types without a shared cross-mode contract", () => {
  assert.throws(
    () => sanitizePublishedQuestion({
      question_no: 1,
      text_en: "Unsupported",
      answer: { type: "future-answer", correct: "1" },
    }),
    /not supported for publishing/,
  );
});

test("publishes multiple-answer values through the shared contract", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Enter all prime factors",
    answer: { type: "multiple_answer", correct: ["2", "3", "5"], inputType: "number", orderRequired: true, separator: "×" },
  });
  assert.deepEqual(question.answer, { type: "multiple_answer", correct: ["2", "3", "5"], inputType: "number", orderRequired: true, separator: "×" });
});

test("AI and review changes do not affect hashes, but dynamic code changes do", () => {
  const base = {
    question_no: 1,
    text_en: "Value?",
    answer: { type: "input", correct: "4" },
    advancedDynamic: dynamic,
  };
  const first = sanitizePublishedQuestion({
    ...base,
    verified: false,
    aiResponse: { generatedAt: "one" } as never,
  });
  const second = sanitizePublishedQuestion({
    ...base,
    verified: true,
    aiResponse: { generatedAt: "two" } as never,
  });
  assert.equal(
    hashPublishedQuestions([first]),
    hashPublishedQuestions([second]),
  );
  const changed = sanitizePublishedQuestion({
    ...base,
    advancedDynamic: { ...dynamic, paramsGeneratorTs: "() => ({ value: 5 })" },
  });
  assert.notEqual(
    hashPublishedQuestions([first]),
    hashPublishedQuestions([changed]),
  );
});

test("publishes fixed choice ordering as runtime answer metadata", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Pick",
    answer: {
      type: "choice",
      correct: "A",
      choices: { A: "First", B: "Second" },
      fixed: true,
    },
  });
  assert.equal(question.answer.fixed, true);
});

test("publishes rendering-only choice formatter source", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Pick a time",
    answer: {
      type: "choice",
      correct: "A",
      choices: {
        A: { $type: "maths-time", minutes: 1200 },
        B: { $type: "maths-time", minutes: 1230 },
      },
      format: {
        $type: "function",
        source: "(value) => value.format('hh:mm')",
      },
    },
  });
  assert.deepEqual(question.answer.format, {
    $type: "function",
    source: "(value) => value.format('hh:mm')",
  });
});

test("publishes the shared input control type for single-input answers", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Enter a number",
    answer: {
      type: "input",
      correct: "12",
      inputType: "number",
    },
  });
  assert.equal(question.answer.inputType, "number");
});

test("publishes required-solution metadata for every answer type and nested answer", () => {
  const input = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Enter a number",
    answer: { type: "input", correct: "42", solutionRequired: true },
  });
  const nested = sanitizePublishedQuestion({
    question_no: 2,
    text_en: "Complete both parts",
    answer: {
      type: "multiple_input",
      correct: ["1", "2"],
      solutionRequired: true,
      inputs: [
        { question_en: "First", correct: "1", solutionRequired: true },
        { question_en: "Second", correct: "2" },
      ],
    },
  });
  const multiple = sanitizePublishedQuestion({
    question_no: 3,
    text_en: "Enter every answer",
    answer: { type: "multiple_answer", correct: ["2", "4"], solutionRequired: true },
  });
  const choice = sanitizePublishedQuestion({
    question_no: 4,
    text_en: "Choose an answer",
    answer: { type: "choice", correct: "A", choices: { A: "One" }, solutionRequired: true },
  });

  assert.equal(input.answer.solutionRequired, true);
  assert.equal(nested.answer.solutionRequired, true);
  assert.equal(nested.answer.inputs?.[0]?.solutionRequired, true);
  assert.equal(nested.answer.inputs?.[1]?.solutionRequired, undefined);
  assert.equal(multiple.answer.solutionRequired, true);
  assert.equal(choice.answer.solutionRequired, true);
});

test("publishes multiple-answer controls inside nested questions", () => {
  const question = sanitizePublishedQuestion({
    question_no: 11,
    text_en: "Complete both parts",
    answer: {
      type: "multiple_input",
      correct: ['["345","354","435"]', "2624"],
      inputs: [
        {
          question_en: "Write every three-digit number",
          type: "multiple_answer",
          correct: ["345", "354", "435"],
          inputType: "number",
          separator: "+",
        },
        {
          question_en: "Find their sum",
          correct: "2624",
          inputType: "number",
        },
      ],
    },
  });

  assert.deepEqual(question.answer.inputs?.[0], {
    question_en: "Write every three-digit number",
    type: "multiple_answer",
    correct: ["345", "354", "435"],
    inputType: "number",
    separator: "+",
  });
  assert.deepEqual(question.answer.inputs?.[1], {
    question_en: "Find their sum",
    correct: "2624",
    inputType: "number",
  });
});

test("publishes alphabet questions with their independent runtime contract", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    type: "alphabet",
    letter: "A",
    uppercase: "A",
    lowercase: "a",
    pronunciation: "ay",
  });
  assert.deepEqual(question, {
    question_no: 1,
    type: "alphabet",
    letter: "A",
    uppercase: "A",
    lowercase: "a",
    pronunciation: "ay",
  });
  assert.equal("answer" in question, false);
  assert.equal("text_en" in question, false);
  assert.equal("samples" in question, false);
});

test("publishes pronunciation sounds without presentation or answer data", () => {
  const question = sanitizePublishedQuestion({
    question_no: 1,
    type: "pronunciation-sound",
    title: "Bảng phát âm b",
    letter: { text: "b", speech: "bờ" },
    tones: [{ text: "sắc", speech: "dấu sắc" }],
    sounds: [{ sound: { text: "i" }, forms: [{ text: "bi" }, { text: "bí" }] }],
  });

  assert.deepEqual(question, {
    question_no: 1,
    type: "pronunciation-sound",
    title: "Bảng phát âm b",
    letter: { text: "b", speech: "bờ" },
    tones: [{ text: "sắc", speech: "dấu sắc" }],
    sounds: [{ sound: { text: "i" }, forms: [{ text: "bi" }, { text: "bí" }] }],
  });
  assert.equal("presentation" in question, false);
  assert.equal("answer" in question, false);
});

test("canonical hashing ignores question and object-key ordering", () => {
  const one = sanitizePublishedQuestion({
    question_no: 1,
    text_en: "One",
    answer: { type: "input", correct: "1" },
  });
  const two = sanitizePublishedQuestion({
    question_no: 2,
    text_en: "Two",
    answer: { correct: "2", type: "input" },
  });
  assert.equal(
    hashPublishedQuestions([one, two]),
    hashPublishedQuestions([two, one]),
  );
  assert.equal(
    canonicalQuestionJson([two, one]),
    canonicalQuestionJson([one, two]),
  );
});

test("image contents and non-asset references cannot be published", () => {
  assert.throws(
    () =>
      sanitizePublishedQuestion({
        question_no: 1,
        text_en: "Image",
        image_datas: ["data:image/png;base64,abc"],
        answer: { type: "input", correct: "1" },
      }),
    /asset references/,
  );
});

test("records the last successful published hash in the local quiz manifest", async (t) => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-publishing-"),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(
    manifestPath,
    JSON.stringify({ id: "quiz", untouched: true }),
  );
  const hash = "b".repeat(64);
  await recordPublishedHash(manifestPath, hash, "2026-08-04T01:00:00.000Z");
  const saved = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  assert.deepEqual(saved, {
    id: "quiz",
    untouched: true,
    publishedHash: hash,
    publishedAt: "2026-08-04T01:00:00.000Z",
  });
});

test("publishes a multiple-answer verifier and rejects a malformed one", () => {
  const publish = (verify: unknown, type = "multiple_answer") => sanitizePublishedQuestion({
    question_no: 1,
    text_en: "Two numbers that add up to 6",
    answer: { type, correct: type === "multiple_answer" ? ["1", "5"] : "1", verify },
  });
  const verify = { $type: "function", source: "([a, b]) => a + b === 6" };
  assert.deepEqual(publish(verify).answer.verify, verify);
  assert.equal(publish(undefined).answer.verify, undefined);
  assert.throws(() => publish({ $type: "function", source: "" }), /answer\.verify is invalid/);
  assert.throws(() => publish(verify, "input"), /answer\.verify is invalid/);
  const inputs = [["1", "5"], ["2", "4"]].map((correct, index) => ({ type: "multiple_answer", label_vn: `Cách ${index + 1}`, correct, inputType: "number" }));
  assert.deepEqual(sanitizePublishedQuestion({
    question_no: 1, text_en: "Two ways.", answer: { type: "multiple_input", correct: ['["1","5"]', '["2","4"]'], inputs, verify },
  }).answer.verify, verify);
});

test("publishes an answer given by label and rejects one that is not", () => {
  const publish = (correct: unknown, type = "input") => sanitizePublishedQuestion({ question_no: 11, text_en: "a) One? b) Two?", answer: { type, correct } });
  assert.deepEqual(publish({ a: "11", b: 12 }).answer.correct, { a: "11", b: "12" });
  assert.equal(publish("11, 12").answer.correct, "11, 12");
  assert.throws(() => publish({ a: "11" }), /answer\.correct is invalid/);
  assert.throws(() => publish({ a: "11", b: "" }), /answer\.correct is invalid/);
  assert.throws(() => publish({ a: "11", b: "12" }, "text_choice"), /answer\.correct is invalid/);
});

test("items to pick in order are published with the question, and must hold every right value", () => {
  const answer = { type: "multiple_answer", correct: ["b", "a"], inputType: "text", orderRequired: true,
    options: [{ value: "b", text_en: "$b$" }, { value: "a" }, { value: "c" }] };
  assert.deepEqual(sanitizePublishedQuestion({ question_no: 1, text_en: "Q", answer }).answer, answer);
  assert.throws(() => sanitizePublishedQuestion({ question_no: 1, text_en: "Q", answer: { ...answer, correct: ["b", "d"] } }), /not one of its options/);
});

test("publishes two pairs in any order, and rejects a pair without a value", () => {
  const publish = (inputs: unknown[], extra = {}) => sanitizePublishedQuestion({ question_no: 2, text_en: "Two pairs.",
    answer: { type: "multiple_input", correct: ["", ""], inputs, anyOrder: true, ...extra } }).answer;
  const inputs = [{ correct: { x: "6", y: "5" } }, { correct: { x: "3", y: "10" } }];
  const published = publish(inputs);
  assert.deepEqual("inputs" in published && [published.inputs, published.anyOrder], [inputs, true]);
  assert.throws(() => publish([{ correct: { x: "6", y: "" } }, inputs[1]]), /needs a value for each label/);
  assert.throws(() => publish(inputs, { anyOrder: "yes" }), /anyOrder is invalid/);
});
