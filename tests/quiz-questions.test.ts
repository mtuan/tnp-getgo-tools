import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createQuizQuestion,
  deleteQuizQuestion,
  loadQuizQuestions,
  markAllQuizQuestionsReviewed,
  normalizeLegacyOriginParamsSource,
  reorderQuizQuestions,
  resetQuizQuestion,
  saveQuizQuestion,
} from "../src/features/quiz-editor/repository/quiz-questions.js";

test("saving formats every dynamic code section including callback origin params", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-format-all-"));
  const manifestPath = path.join(directory, "quiz.json");
  await fs.writeFile(manifestPath, "{}");

  const saved = await saveQuizQuestion(manifestPath, {
    question_no: 1,
    text_en: "Question",
    answer: { type: "input", correct: "1" },
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: "()=>{const value=1;return {value}}",
      questionGeneratorTs: "({value})=>{return {question_no:1,text_en:`${value}`,answer:QB.answer.input(value)}}",
      originParamsTs: "()=>{const value=1;return {value}}",
      explanationGeneratorTs: "({value})=>{return {en:`${value}`,vi:''}}",
    },
  } as never);

  assert.equal(saved.advancedDynamic?.paramsGeneratorTs, "() => {\n  const value = 1\n  return { value }\n}");
  assert.match(saved.advancedDynamic?.questionGeneratorTs ?? "", /^\(\{ value \}\) => \{\n/);
  assert.equal(saved.advancedDynamic?.originParamsTs, "() => {\n  const value = 1\n  return { value }\n}");
  assert.match(saved.advancedDynamic?.explanationGeneratorTs ?? "", /^\(\{ value \}\) => \{\n/);
});

test("marks all split questions reviewed in one bulk operation", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-review-all-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  const questionsDirectory = path.join(directory, "questions");
  await fs.writeFile(manifestPath, "{}");
  await fs.mkdir(questionsDirectory);
  await Promise.all([
    fs.writeFile(
      path.join(questionsDirectory, "q1.json"),
      JSON.stringify({ question_no: 1, verified: false, text_en: "First" }),
    ),
    fs.writeFile(
      path.join(questionsDirectory, "q2.json"),
      JSON.stringify({ question_no: 2, status: "reviewed", text_en: "Second" }),
    ),
  ]);

  const reviewed = await markAllQuizQuestionsReviewed(manifestPath);

  assert.equal(reviewed.length, 2);
  assert.ok(reviewed.every((question) => question.status === "verified"));
  const first = JSON.parse(
    await fs.readFile(path.join(questionsDirectory, "q1.json"), "utf8"),
  );
  assert.equal(first.status, "verified");
  assert.equal(first.verified, undefined);
  assert.equal(first.text_en, "First");
});

test("creates, reorders, and deletes only split question files", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-question-crud-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  const rawJson = JSON.stringify({
    questions: [{ question_no: 99, text_en: "Original JSON" }],
  });
  const rawTs = "export default { questions: [] }\n";
  await fs.writeFile(manifestPath, "{}");
  await fs.writeFile(path.join(directory, "raw.json"), rawJson);
  await fs.writeFile(path.join(directory, "raw.ts"), rawTs);
  await saveQuizQuestion(manifestPath, {
    question_no: 1,
    text_en: "First",
    answer: { type: "input", correct: "1" },
  });
  await saveQuizQuestion(manifestPath, {
    question_no: 2,
    text_en: "Second",
    answer: { type: "input", correct: "2" },
  });

  const created = await createQuizQuestion(manifestPath);
  assert.equal(created.question_no, 3);

  const reordered = await reorderQuizQuestions(manifestPath, ["3", "1", "2"]);
  assert.deepEqual(
    reordered.map((question) => question.question_no),
    [1, 2, 3],
  );
  assert.deepEqual(
    reordered.map((question) => question.text_en),
    ["", "First", "Second"],
  );

  const remaining = await deleteQuizQuestion(manifestPath, "2");
  assert.deepEqual(
    remaining.map((question) => question.question_no),
    [1, 2],
  );
  assert.deepEqual(
    remaining.map((question) => question.text_en),
    ["", "Second"],
  );
  assert.deepEqual(
    (await fs.readdir(path.join(directory, "questions"))).sort(),
    ["q2.json", "q3.json"],
  );
  await deleteQuizQuestion(manifestPath, "1");
  await deleteQuizQuestion(manifestPath, "1");
  assert.deepEqual(await loadQuizQuestions(manifestPath), []);
  assert.equal(
    JSON.parse(await fs.readFile(manifestPath, "utf8")).questionStorageVersion,
    "questions-v1",
  );
  assert.equal(
    await fs.readFile(path.join(directory, "raw.json"), "utf8"),
    rawJson,
  );
  assert.equal(
    await fs.readFile(path.join(directory, "raw.ts"), "utf8"),
    rawTs,
  );
});

test("upgrades an empty manually created quiz without reading legacy raw files", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-manual-quiz-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(
    manifestPath,
    JSON.stringify({ source: { format: "manual-v1" } }),
  );

  assert.deepEqual(await loadQuizQuestions(manifestPath), []);
  assert.equal(
    JSON.parse(await fs.readFile(manifestPath, "utf8")).questionStorageVersion,
    "questions-v1",
  );
  assert.deepEqual(await fs.readdir(path.join(directory, "questions")), []);
});

test("creates alphabet question records for alphabet quizzes", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-alphabet-quiz-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(
    manifestPath,
    JSON.stringify({ type: "alphabet", language: "vi" }),
  );

  const created = await createQuizQuestion(manifestPath);

  assert.equal(created.type, "alphabet");
  assert.deepEqual(created, {
    question_no: 1,
    type: "alphabet",
    letter: "",
    uppercase: "",
    lowercase: "",
    pronunciation: "",
    resources: [],
  });
  assert.equal(
    "samples" in
      JSON.parse(
        await fs.readFile(path.join(directory, "questions", "q1.json"), "utf8"),
      ),
    false,
  );
});

test("upgrades the temporary nested alphabet shape without contest-question fields", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-alphabet-upgrade-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.mkdir(path.join(directory, "questions"));
  await fs.writeFile(
    manifestPath,
    JSON.stringify({
      type: "alphabet",
      language: "en",
      questionStorageVersion: "questions-v1",
    }),
  );
  await fs.writeFile(
    path.join(directory, "questions", "q1.json"),
    JSON.stringify({
      question_no: 1,
      type: "alphabet",
      alphabet: {
        letter: "A",
        uppercase: "A",
        lowercase: "a",
        samples: [{ text: "Apple" }],
      },
      authoringMode: "advanced-dynamic",
      advancedDynamic: { paramsGeneratorTs: "() => ({})" },
    }),
  );

  const [loaded] = await loadQuizQuestions(manifestPath);
  assert.deepEqual(loaded, {
    question_no: 1,
    type: "alphabet",
    letter: "A",
    uppercase: "A",
    lowercase: "a",
    resources: [],
  });
});

test("converts raw questions, extracts inline images, and then prefers q files", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-questions-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(manifestPath, "{}");
  await fs.writeFile(
    path.join(directory, "raw.json"),
    JSON.stringify({
      questions: [
        {
          question_no: 1,
          category: "logic",
          text_en: ["Which image?"],
          image_datas: ["data:image/png;base64,aGVsbG8="],
          answer: {
            correct: "A",
            choices: { A: "data:image/jpeg;base64,d29ybGQ=", B: "None" },
          },
        },
      ],
    }),
  );

  const converted = await loadQuizQuestions(manifestPath);
  assert.equal(converted.length, 1);
  assert.deepEqual(converted[0].image_datas, ["asset:question-1.png"]);
  assert.equal(
    (converted[0].answer as { choices: { A: string } }).choices.A,
    "asset:question-1-A.jpg",
  );
  assert.equal(converted[0].authoringMode, "advanced-dynamic");
  assert.match(
    converted[0].advancedDynamic?.questionGeneratorTs ?? "",
    /QB\.answer\.fixedChoice/,
  );
  await fs.access(path.join(directory, "assets", "question-1.png"));
  await fs.access(path.join(directory, "assets", "question-1-A.jpg"));

  const changed = {
    ...converted[0],
    category: "updated",
    aiResponse: {
      generatedAt: "2026-08-03T00:00:00.000Z",
      processingTimeMs: 12_345,
      model: "test-model",
      proposal: {
        paramsGeneratorTs: "() => ({})",
        questionGeneratorTs: "({}) => ({})",
        originParamsTs: "{ a: 2, d: 3 }",
        explanationGeneratorTs: "({}) => ({ en: '' })",
        parameterizedValues: [],
        explanation: "Test explanation",
        assumptions: [],
        warnings: [],
        confidence: 1,
      },
      usage: {
        inputTokens: 1,
        outputTokens: 2,
        totalTokens: 3,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
      },
    },
  };
  await saveQuizQuestion(manifestPath, changed);
  await fs.writeFile(
    path.join(directory, "raw.json"),
    JSON.stringify({ questions: [] }),
  );
  const loaded = await loadQuizQuestions(manifestPath);
  assert.equal(loaded[0].category, "updated");
  assert.equal(loaded[0].aiResponse?.model, "test-model");
  assert.equal(loaded[0].aiResponse?.processingTimeMs, 12_345);
  assert.equal(loaded[0].aiResponse?.proposal.originParamsTs, "{ a: 2, d: 3 }");
  assert.equal(
    loaded[0].advancedDynamic?.explanationGeneratorTs,
    "({}) => {\n  return { en: '', vi: '' }\n}",
  );

  const questionPath = path.join(directory, "questions", "q1.json");
  const unformatted = JSON.parse(await fs.readFile(questionPath, "utf8"));
  unformatted.advancedDynamic.questionGeneratorTs =
    "({}) => {\n return {\nquestion_no: 1,\n answer: QB.answer.choice('A', { A: 'one', B: 'two' })\n}\n}";
  await fs.writeFile(questionPath, JSON.stringify(unformatted));
  const formattedOnLoad = await loadQuizQuestions(manifestPath);
  assert.match(
    formattedOnLoad[0].advancedDynamic?.questionGeneratorTs ?? "",
    /\n  return \{\n    question_no: 1,/,
  );

  const reset = await resetQuizQuestion(manifestPath, {
    ...formattedOnLoad[0],
    aiFixHistory: [{ generatedAt: "2026-08-03T00:01:00.000Z" } as never],
  });
  assert.equal(reset.aiResponse, undefined);
  assert.equal(reset.aiFixHistory, undefined);
  assert.equal(reset.verified, undefined);
  assert.equal(reset.status, undefined);
  assert.equal(reset.authoringMode, "advanced-dynamic");
  assert.match(reset.advancedDynamic?.paramsGeneratorTs ?? "", /return \{\}/);
  assert.match(
    reset.advancedDynamic?.questionGeneratorTs ?? "",
    /QB\.answer\.fixedChoice/,
  );

  const reloadedReset = await loadQuizQuestions(manifestPath);
  assert.equal(reloadedReset[0].aiResponse, undefined);
  assert.equal(reloadedReset[0].aiFixHistory, undefined);
});

test("saves and reloads a syntax-invalid question draft verbatim", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-invalid-draft-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  const invalidParams =
    "() => {\n  const side = QB.rnd.int(2, 10)\n  return { side }}\n}";
  await fs.writeFile(manifestPath, "{}");
  await fs.mkdir(path.join(directory, "questions"));

  const saved = await saveQuizQuestion(manifestPath, {
    question_no: 1,
    verified: false,
    authoringMode: "advanced-dynamic",
    advancedDynamic: {
      paramsGeneratorTs: invalidParams,
      questionGeneratorTs:
        "({ side, answer }) => {\n  return { question_no: 1, text_en: `${side}`, answer }\n}",
      originParamsTs: "{}",
      explanationGeneratorTs: "({}) => {\n  return { en: '', vi: '' }\n}",
    },
  });

  assert.equal(saved.advancedDynamic?.paramsGeneratorTs, invalidParams);
  assert.match(
    saved.advancedDynamic?.draftSourceTs as string,
    /return \{ side \}\}/,
  );

  const reloaded = await loadQuizQuestions(manifestPath);
  assert.equal(reloaded[0].advancedDynamic?.paramsGeneratorTs, invalidParams);
});

test("creates and resets question files from raw.ts before falling back to raw.json", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-questions-ts-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(manifestPath, "{}");
  await fs.writeFile(
    path.join(directory, "raw.json"),
    JSON.stringify({
      questions: [
        {
          question_no: 1,
          category: "json fallback",
          text_en: "JSON",
          answer: { correct: "JSON" },
        },
      ],
    }),
  );
  await fs.writeFile(
    path.join(directory, "raw.ts"),
    `import QB from 'legacy-builder'
export default { questions: [
  QB.template(
    { value: 4 },
    () => ({ value: 5 }),
    ({ value }) => ({ question_no: 1, category: 'TypeScript source', text_en: \`Value: \${value}\`, answer: QB.answer.input(value) }),
  ),
] }
`,
  );

  const created = await loadQuizQuestions(manifestPath);
  assert.equal(created[0].category, "TypeScript source");
  assert.equal(created[0].text_en, "Value: 4");
  assert.match(created[0].advancedDynamic?.paramsGeneratorTs ?? "", /value: 5/);
  assert.match(created[0].advancedDynamic?.questionGeneratorTs ?? "", /Value:/);
  assert.equal(created[0].advancedDynamic?.originParamsTs, "{ value: 4 }");

  const reset = await resetQuizQuestion(manifestPath, {
    ...created[0],
    category: "edited",
    aiResponse: {} as never,
  });
  assert.equal(reset.category, "TypeScript source");
  assert.equal(reset.aiResponse, undefined);
  assert.match(reset.advancedDynamic?.paramsGeneratorTs ?? "", /return \{\}/);
  assert.match(reset.advancedDynamic?.questionGeneratorTs ?? "", /QB\.answer\.input\(['"]4['"]\)/);
});

test("reset preserves a catch-all choice as otherChoice", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-reset-other-choice-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(manifestPath, "{}");
  await fs.writeFile(
    path.join(directory, "raw.json"),
    JSON.stringify({
      questions: [
        {
          question_no: 7,
          text_en: "Which figure is correct?",
          answer: {
            type: "choice",
            correct: "B",
            choices: {
              A: "one",
              B: "two",
              C: "three",
              D: "four",
              F: "None of the above",
            },
            otherChoiceKey: "F",
          },
        },
      ],
    }),
  );

  const [created] = await loadQuizQuestions(manifestPath);
  const reset = await resetQuizQuestion(manifestPath, {
    ...created,
    text_en: "Edited",
  });
  const source = reset.advancedDynamic?.questionGeneratorTs ?? "";

  assert.match(source, /QB\.answer\.fixedChoice/);
  assert.match(source, /otherChoice: ['"]None of the above['"]/);
  assert.doesNotMatch(source, /\.\.\.QB\.answer|otherChoiceKey:/);
});

test("recovers incomplete raw.ts origin fixtures from the matching raw.json question", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "getgo-questions-origin-fallback-"),
  );
  const manifestPath = path.join(directory, "manifest.json");
  await fs.writeFile(manifestPath, "{}");
  await fs.writeFile(
    path.join(directory, "raw.json"),
    JSON.stringify({
      questions: [
        {
          question_no: 1,
          text_en: "The saved list totals 600.",
          answer: { type: "input", correct: 600 },
        },
      ],
    }),
  );
  await fs.writeFile(
    path.join(directory, "raw.ts"),
    `import QB from 'legacy-builder'
export default { questions: [
  QB.template(
    () => ({ values: [100, 200, 300] }),
    ({ values }) => ({ question_no: 1, text_en: \`Total: \${values.reduce((a, b) => a + b, 0)}\`, answer: QB.answer.input(600) }),
    {},
  ),
] }
`,
  );

  const created = await loadQuizQuestions(manifestPath);
  assert.equal(created.length, 1);
  assert.equal(created[0].text_en, "The saved list totals 600.");
  assert.equal((created[0].answer as { correct: number }).correct, 600);
  assert.match(
    created[0].advancedDynamic?.questionGeneratorTs ?? "",
    /values\.reduce/,
  );
  assert.deepEqual(created[0].migrationError, {
    stage: "origin-render",
    message: "Cannot read properties of undefined (reading 'reduce')",
  });
});

test("normalizes legacy original-parameter callbacks into object expressions", () => {
  assert.equal(
    normalizeLegacyOriginParamsSource("() => ({ pairs: 25, feet: 100 })"),
    "{ pairs: 25, feet: 100 }",
  );
  assert.equal(
    normalizeLegacyOriginParamsSource(
      "() => { return { pairs: 25, feet: 100 }; }",
    ),
    "{ pairs: 25, feet: 100 }",
  );
  assert.equal(
    normalizeLegacyOriginParamsSource("{ pairs: 25, feet: 100 }"),
    "{ pairs: 25, feet: 100 }",
  );
});

test("a quiz's saved questions are read for a preview without changing its files", async () => {
  const { readSavedQuizQuestions } = await import("../src/features/quiz-editor/repository/quiz-questions-read.js");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-read-questions-"));
  const manifestPath = path.join(directory, "quiz.json");
  await fs.writeFile(manifestPath, "{}\n");
  await fs.mkdir(path.join(directory, "questions"));
  await fs.writeFile(path.join(directory, "questions", "q2.json"), JSON.stringify({ question_no: 2, text_en: "Two" }));
  await fs.writeFile(path.join(directory, "questions", "q1.json"), JSON.stringify({ question_no: 1, text_en: "One" }));
  const records = await readSavedQuizQuestions(manifestPath);
  assert.deepEqual(records.map(item => "record" in item ? item.record.question_no : item.question.id), [1, 2]);
  assert.equal(await fs.readFile(manifestPath, "utf8"), "{}\n");
});

test("a content-v3 question is read in its content format, for the preview to show its text", async () => {
  const { readSavedQuizQuestions } = await import("../src/features/quiz-editor/repository/quiz-questions-read.js");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-read-v2-"));
  await fs.mkdir(path.join(directory, "questions"));
  const sample = { schemaVersion: 2, id: "q1", order: 0, status: "reviewed", type: "competition-question", text: { en: "Six points", vi: "Sáu điểm" },
    answer: { type: "multiple_choice", choices: { A: "1", B: "2" }, correct: "A" }, explanation: { en: "Because", vi: "Vì" } };
  await fs.writeFile(path.join(directory, "questions", "q1.json"), JSON.stringify(sample));
  const [item] = await readSavedQuizQuestions(path.join(directory, "manifest.json"));
  assert.ok("question" in item && item.question.type === "competition-question");
  assert.deepEqual("question" in item && "text" in item.question ? item.question.text : null, { en: "Six points", vi: "Sáu điểm" });
});
