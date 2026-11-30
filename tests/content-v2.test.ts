import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertContentV2Relationship,
  automaticMarketplaceTopicTags,
  contentV2QuizPublishContractVersion,
  contentV2QuizSchema,
  contentV2TopicPublishContractVersion,
  contentV2QuestionSchema,
  contentSourceFromExplanation,
  competitionPaperQuizSchema,
  contentV2TopicSchema,
  hashContentV2,
  sanitizeContentV2Topic,
  sanitizeContentV2Quiz,
  sanitizeContentV2Question,
  marketplaceTopicState,
  localizedText,
  marketplaceTopicPublishContractVersion,
  sanitizeMarketplaceTopic,
  withMarketplaceTopicState,
} from "../src/features/topics/domain/content-v2.js";

import { buildContentV2QuestionsCode } from "../src/features/topics/main/firestore-publishing.js";
import {
  saveContentV2Question,
  saveContentV2Quiz,
  saveContentV2Topic,
  loadContentV2WorkspaceFromFiles,
  calculateContentV2QuizHash,
  readContentV2QuizPublishState,
  readContentV2TopicPublishState,
  reconcileContentV2QuizPublishState,
  resolveContentV2QuizSourcePdf,
  writeContentV2QuizPublishState,
  writeContentV2TopicPublishState,
} from "../src/features/topics/repository/content-v2-repository.js";
import { marketplaceSyncPlan } from "../src/features/topics/domain/marketplace-sync-plan.js";
import { sanitizeVietnamesePronunciationQuestion } from "../src/features/quiz-editor/domain/pronunciation-safety.js";
import { defaultSafeWordDictionary, findUnsafeContent } from "../src/features/content-safety/domain/content-safety.js";
import { assertRepositoryContentSafe, saveSafeWordDictionary } from "../src/features/content-safety/repository/content-safety-repository.js";
import { parseTextContentIcon, textContentIconRows } from "../src/shared/domain/content-icon.js";

test("content v2 contest text supports bilingual values and legacy strings", () => {
  const topic = contentV2TopicSchema.parse({
    schemaVersion: 2,
    id: "itmc-r1-3",
    type: "competition",
    title: { en: "ITMC - Round 1 - Grade 3", vi: "ITMC - Vòng 1 - Lớp 3" },
    description: { en: "International Talent Mathematics Contest", vi: "Kỳ thi Toán học Tài năng Quốc tế" },
    subjects: ["mathematics"],
    grades: [3],
    subject: "mathematics",
    rounds: [{ id: "r1", title: { en: "Round 1", vi: "Vòng 1" } }],
    gradeGroups: [{ id: "grade-3", title: { en: "Grade 3", vi: "Lớp 3" }, grades: [3] }],
  });
  assert.equal(localizedText(topic.title, "vi"), "ITMC - Vòng 1 - Lớp 3");
  assert.deepEqual(topic.subjects, ["mathematics"]);
  assert.deepEqual(topic.grades, [3]);
  assert.deepEqual(topic.supportedLanguages, ["en", "vi"]);
  assert.equal(localizedText("Legacy title", "vi"), "Legacy title");
});

test("competition question explanations preserve image assets", () => {
  const question = contentV2QuestionSchema.parse({
    schemaVersion: 2,
    id: "q1",
    type: "competition-question",
    order: 0,
    status: "pending",
    text: { en: "Question" },
    assets: [],
    answer: { type: "input", correct: 1 },
    explanation: {
      en: "Explanation",
      images: ["asset:explanation.png"],
    },
  });
  assert.equal(question.type, "competition-question");
  assert.deepEqual(question.explanation?.images, ["asset:explanation.png"]);
});

test("marketplace topic languages follow topic information", () => {
  const topic = contentV2TopicSchema.parse({
    schemaVersion: 2,
    id: "amc-8",
    type: "competition",
    title: "AMC 8",
    subject: "mathematics",
    rounds: [],
    gradeGroups: [],
    supportedLanguages: ["en"],
    marketplace: { languages: ["vi"] },
  });
  assert.deepEqual(sanitizeMarketplaceTopic(topic).languages, ["en"]);
});

test("content v2 competition quizzes persist supported languages and default legacy quizzes to both", () => {
  const base = {
    schemaVersion: 2,
    id: "pot-4-1",
    topicId: "archimedes-maths-3e2",
    type: "competition-paper",
    title: "Phiếu Ôn Tập số 4.1",
    description: "",
    sharedCode: "",
    status: "pending",
    order: 0,
    grade: "3",
    round: "main",
    year: "2026",
  } as const;

  assert.deepEqual(competitionPaperQuizSchema.parse(base).supportedLanguages, ["en", "vi"]);
  assert.deepEqual(
    competitionPaperQuizSchema.parse({ ...base, supportedLanguages: ["vi"] }).supportedLanguages,
    ["vi"],
  );
});

test("content v2 source locators support remote and local topic, quiz, and question sources", () => {
  const topic = contentV2TopicSchema.parse({
    schemaVersion: 2, id: "amc-8", src: "https://example.com/amc.pdf", type: "competition",
    title: "AMC 8", subject: "mathematics", rounds: [], gradeGroups: [],
  });
  const quiz = competitionPaperQuizSchema.parse({
    schemaVersion: 2, id: "amc-8-2026", src: "./paper.pdf", topicId: topic.id,
    type: "competition-paper", title: "2026 AMC 8", description: "", sharedCode: "",
    grade: "8", round: "amc-8", year: "2026",
  });
  const question = contentV2QuestionSchema.parse({
    schemaVersion: 2, id: "q1", src: "/tmp/amc-8-q1.pdf", order: 0,
    type: "competition-question", text: { en: "Question" }, assets: [], answer: {},
  });
  assert.equal(topic.src, "https://example.com/amc.pdf");
  assert.equal(quiz.src, "./paper.pdf");
  assert.equal(question.src, "/tmp/amc-8-q1.pdf");
});

test("an empty question source is derived from a labelled explanation link", () => {
  const sourceUrl = "https://artofproblemsolving.com/wiki/example";
  const question = contentV2QuestionSchema.parse({
    schemaVersion: 2, id: "q1", order: 0, type: "competition-question",
    text: { en: "Question" }, assets: [], answer: {},
    explanation: { en: `A solution.\n\n[Source](${sourceUrl})` },
  });
  assert.equal(question.src, sourceUrl);
  assert.equal(contentSourceFromExplanation({ vi: `Nguồn: ${sourceUrl}.` }), sourceUrl);
  assert.equal(contentV2QuestionSchema.parse({ ...question, src: "./local.pdf" }).src, "./local.pdf");
});

test("question source extraction is retained for authoring and excluded from publishing", () => {
  const question = contentV2QuestionSchema.parse({
    schemaVersion: 2,
    id: "q1",
    order: 0,
    type: "competition-question",
    text: { en: "Question" },
    assets: [],
    answer: { type: "input", correct: "1" },
    sourceContent: {
      schemaVersion: 1,
      document: "source-extract/document.json",
      pages: [1],
      rawText: "1. Question",
      elements: [{ id: "p1-text-1", type: "text", page: 1, bbox: [1, 2, 3, 4], text: "1. Question" }],
    },
  });
  assert.equal(question.sourceContent?.rawText, "1. Question");
  assert.equal("sourceContent" in sanitizeContentV2Question(question), false);
});

test("content v2 text icons use an extensible object and accept legacy strings", () => {
  const icon = { type: "text" as const, text: "ITMC", theme: "emerald" as const };
  const topic = contentV2TopicSchema.parse({
    schemaVersion: 2,
    id: "itmc-r1-3",
    type: "competition",
    title: "ITMC - Round 1 - Grade 3",
    subject: "mathematics",
    icon,
    rounds: [],
    gradeGroups: [],
  });
  assert.deepEqual(topic.icon, icon);
  assert.deepEqual(parseTextContentIcon(topic.icon), icon);
  assert.deepEqual(parseTextContentIcon("text:emerald:IKMC"), { ...icon, text: "IKMC" });
  assert.deepEqual(parseTextContentIcon("text:#e11d48:SEAMO"), { type: "text", text: "SEAMO", theme: "rose" });
  assert.deepEqual(parseTextContentIcon("text:#e11d48:SEA-MO"), { type: "text", text: "SEA-MO", theme: "rose" });
  assert.deepEqual(parseTextContentIcon({ type: "text", text: "HE-LIX", color: "#0891b2" }), { type: "text", text: "HE-LIX", theme: "cyan" });
  assert.deepEqual(parseTextContentIcon("text:#e11d48:TOOLONG"), { type: "text", text: "TOOLONG", theme: "rose" });
  assert.deepEqual(parseTextContentIcon("text:violet:POT249"), { type: "text", text: "POT249", theme: "violet" });
  assert.deepEqual(parseTextContentIcon("text:violet:ABC/12.3"), { type: "text", text: "ABC/12.3", theme: "violet" });
  assert.equal(parseTextContentIcon("text:violet:1234567890123"), null);
});

test("text icons balance default rows and honor one explicit separator", () => {
  assert.deepEqual(textContentIconRows("POT249"), ["POT", "249"]);
  assert.deepEqual(textContentIconRows("A/+.B"), ["A/+", ".B"]);
  assert.deepEqual(textContentIconRows("ABC-123456"), ["ABC", "123456"]);
  assert.deepEqual(textContentIconRows("ABC--12"), ["ABC-", "-12"]);
  assert.deepEqual(textContentIconRows("-"), ["-", ""]);
  assert.equal(textContentIconRows("1234567-ABC"), null);
});

test("content safety finds bilingual whole words and reports their data paths", () => {
  const findings = findUnsafeContent({ text: { en: "This is shit", vi: "Không dùng từ đĩ" }, safe: "classic lesson" }, defaultSafeWordDictionary);
  assert.deepEqual(findings.map(item => [item.language, item.term, item.path]), [
    ["en", "shit", "$.text.en"],
    ["vi", "đĩ", "$.text.vi"],
  ]);
});

test("content safety catches Vietnamese slang and alternate spellings", () => {
  const variants = ["zú", "dú", "dzú", "vếu", "vãi", "cứt", "kứt", "đái"];
  for (const term of variants) {
    const findings = findUnsafeContent({ text: `Nội dung ${term} không phù hợp` }, defaultSafeWordDictionary);
    assert.ok(findings.some(item => item.language === "vi" && item.term === term), `Expected “${term}” to be blocked`);
  }
});

test("content safety publishing guard reads the repository dictionary directly", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-content-safety-"));
  await saveSafeWordDictionary(root, { schemaVersion: 1, words: { en: ["custom blocked phrase"], vi: [] } });
  await assert.rejects(
    assertRepositoryContentSafe(root, "Quiz", { text: "A custom blocked phrase appears here" }),
    /Quiz contains blocked content.*custom blocked phrase/u,
  );
  await assert.doesNotReject(assertRepositoryContentSafe(root, "Quiz", { text: "A safe lesson" }));
});

test("content safety permits approved phrases but still blocks other occurrences", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-content-safety-allowed-"));
  await saveSafeWordDictionary(root, {
    schemaVersion: 2,
    words: { en: [], vi: ["vú"] },
    allowedPhrases: { en: [], vi: ["động vật có vú"] },
  });
  await assert.doesNotReject(assertRepositoryContentSafe(root, "Quiz", { text: "Động vật có vú" }));
  await assert.rejects(assertRepositoryContentSafe(root, "Quiz", { text: "Động vật có vú và một từ vú khác" }), /blocked content/u);
});

test("pronunciation safety blanks unsafe forms without shifting tone columns", () => {
  const question = sanitizeVietnamesePronunciationQuestion({
    type: "pronunciation-sound",
    sounds: [{
      sound: { text: "i" },
      forms: [{ text: "đi" }, { text: "đí" }, { text: "đì" }, { text: "đỉ" }, { text: "đĩ", speech: "đĩ" }, { text: "đị" }],
    }],
  });
  assert.deepEqual(question.sounds?.[0]?.forms.map(form => form.text), ["đi", "đí", "đì", "đỉ", "", "đị"]);
  assert.deepEqual(question.sounds?.[0]?.forms[4], { text: "" });
});

test("marketplace topic states map to remote listing flags", () => {
  assert.deepEqual(withMarketplaceTopicState({}, "listed"), {
    state: "listed", listed: true, featured: false,
  });
  assert.deepEqual(withMarketplaceTopicState({}, "featured"), {
    state: "featured", listed: true, featured: true,
  });
  assert.deepEqual(withMarketplaceTopicState({}, "unlisted"), {
    state: "unlisted", listed: false, featured: false,
  });
  assert.deepEqual(withMarketplaceTopicState({}, "hidden"), {
    state: "hidden", listed: false, featured: false,
  });
  assert.equal(marketplaceTopicState({ listed: false }), "unlisted");
  assert.equal(marketplaceTopicState({ featured: true }), "featured");
  assert.equal(marketplaceTopicState(), "unlisted");
  assert.equal(marketplaceTopicState({ state: "removed" }), "unlisted");
});

test("marketplace topic publishing preserves the guest preview flag", () => {
  const published = sanitizeMarketplaceTopic({
    ...alphabetTopic,
    marketplace: { listed: true, preview: true },
  });
  assert.equal(published.preview, true);
});

test("marketplace topic publishing preserves the experimental flag", () => {
  const published = sanitizeMarketplaceTopic({
    ...alphabetTopic,
    marketplace: { listed: true, experimental: true },
  });
  assert.equal(published.experimental, true);
});

test("marketplace topic publishing keeps browse facets separate from normalized search prefixes", () => {
  const published = sanitizeMarketplaceTopic({
    ...alphabetTopic,
    title: { en: "Math Adventures", vi: "Khám phá Toán" },
    subjects: ["maths"],
    grades: [3],
    marketplace: { state: "listed", listed: true, tags: ["Tư duy", "Archimedes"] },
  });
  const browseKeys = published.browseKeys as string[];
  const searchPrefixes = published.searchPrefixes as string[];
  assert.equal(published.publishContractVersion, marketplaceTopicPublishContractVersion);
  assert.ok(browseKeys.includes("public"));
  assert.ok(browseKeys.includes("public|g:3|s:mathematics"));
  assert.ok(browseKeys.includes("admin|g:3|s:mathematics"));
  assert.ok(searchPrefixes.includes("tu-duy"));
  assert.ok(searchPrefixes.includes("arch"));
  assert.ok(!searchPrefixes.includes("math"));
  assert.ok(!browseKeys.some(key => key.includes("|q:")));
  assert.deepEqual(published.filterKeys, []);
});

test("topic titles split into persisted search tags", () => {
  assert.deepEqual(
    automaticMarketplaceTopicTags({ en: "TI-MO Grade 3", vi: "Toán lớp 3" }),
    ["TI", "MO", "TIMO", "Grade", "3", "Toán", "lớp"],
  );
});

const alphabetTopic = {
  schemaVersion: 2 as const,
  id: "kid-learning",
  type: "kid-learning" as const,
  title: "Kids Learning",
  description: "",
  status: "reviewed" as const,
  order: 0,
  supportedLanguages: ["en", "vi"] as ("en" | "vi")[],
  recommendedAgeRange: { minimum: 3, maximum: 7 },
};

const alphabetQuiz = {
  schemaVersion: 2 as const,
  id: "english-alphabet",
  topicId: "kid-learning",
  type: "alphabet" as const,
  title: "English alphabet",
  description: "",
  status: "reviewed" as const,
  order: 0,
  language: "en" as const,
};

test("stores content-v2 publish state separately for each Firebase project", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-publish-state-"));
  const quizFilePath = path.join(root, "quiz.json");
  await fs.writeFile(quizFilePath, "{}");
  await writeContentV2QuizPublishState(quizFilePath, {
    schemaVersion: 1,
    targets: {
      "project-dev": {
        environment: "development",
        projectId: "project-dev",
        contentHash: "a".repeat(64),
        publishedAt: "2026-08-06T00:00:00.000Z",
        items: {},
      },
    },
  });
  const state = await readContentV2QuizPublishState(quizFilePath);
  assert.equal(state.targets["project-dev"]?.environment, "development");
  assert.equal(state.targets["project-dev"]?.contentHash, "a".repeat(64));
});

test("content edits preserve per-item hashes and only mark the target dirty", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-preserve-publish-items-"));
  await saveContentV2Topic(root, alphabetTopic);
  await saveContentV2Quiz(root, alphabetTopic, alphabetQuiz);
  const quizFilePath = path.join(root, "content-v2", "topics", alphabetTopic.id, "quizzes", alphabetQuiz.id, "quiz.json");
  const item = { kind: "storage-object" as const, path: "assets/a.png", hash: "b".repeat(64) };
  await writeContentV2QuizPublishState(quizFilePath, {
    schemaVersion: 1,
    targets: {
      "project-dev": {
        environment: "development",
        projectId: "project-dev",
        contentHash: "a".repeat(64),
        publishedAt: "2026-08-06T00:00:00.000Z",
        items: { "storage-object:assets/a.png": item },
      },
    },
  });

  await saveContentV2Quiz(root, alphabetTopic, alphabetQuiz);
  assert.equal((await readContentV2QuizPublishState(quizFilePath)).targets["project-dev"]?.dirty, undefined);

  await saveContentV2Quiz(root, alphabetTopic, { ...alphabetQuiz, title: "Updated alphabet" });
  const state = await readContentV2QuizPublishState(quizFilePath);
  assert.equal(state.targets["project-dev"]?.dirty, true);
  assert.deepEqual(state.targets["project-dev"]?.items, { "storage-object:assets/a.png": item });
});

test("matching local content settles only the current target dirty marker", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-settle-publish-state-"));
  const quizFilePath = path.join(root, "quiz.json");
  await fs.writeFile(quizFilePath, "{}");
  const contentHash = "a".repeat(64);
  await writeContentV2QuizPublishState(quizFilePath, {
    schemaVersion: 1,
    targets: {
      "project-dev": {
        environment: "development",
        projectId: "project-dev",
        contentHash,
        publishedAt: "2026-08-06T00:00:00.000Z",
        dirty: true,
        items: {},
      },
      "project-staging": {
        environment: "staging",
        projectId: "project-staging",
        contentHash,
        publishedAt: "2026-08-06T00:00:00.000Z",
        dirty: true,
        items: {},
      },
    },
  });

  await reconcileContentV2QuizPublishState(quizFilePath, "project-dev", contentHash);
  let state = await readContentV2QuizPublishState(quizFilePath);
  assert.equal(state.targets["project-dev"]?.dirty, undefined);
  assert.equal(state.targets["project-staging"]?.dirty, true);

  await reconcileContentV2QuizPublishState(quizFilePath, "project-staging", "b".repeat(64));
  state = await readContentV2QuizPublishState(quizFilePath);
  assert.equal(state.targets["project-staging"]?.dirty, true);
});

test("disabled marketplace feature flags do not change published hashes", () => {
  const withoutFlags = sanitizeMarketplaceTopic(alphabetTopic);
  const disabledFlags = sanitizeMarketplaceTopic({
    ...alphabetTopic,
    marketplace: { featured: false, preview: false, experimental: false },
  });
  assert.equal(hashContentV2(withoutFlags), hashContentV2(disabledFlags));
  assert.equal(
    hashContentV2(sanitizeContentV2Quiz(alphabetQuiz)),
    hashContentV2(sanitizeContentV2Quiz({
      ...alphabetQuiz,
      marketplace: { featured: false, preview: false, experimental: false },
    })),
  );
});

test("deprecated quiz state remains authoring-only", () => {
  const quiz = contentV2QuizSchema.parse({
    schemaVersion: 2,
    id: "sample-quiz",
    topicId: "sample-topic",
    type: "competition-paper",
    title: "Sample quiz",
    grade: "1",
    round: "main",
    year: "2026",
    deprecated: true,
  });

  assert.equal(quiz.deprecated, true);
  assert.equal("deprecated" in sanitizeContentV2Quiz(quiz), false);
});

test("a target-aware filesystem snapshot has an empty plan after every local hash is recorded", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-sync-idempotent-"));
  const topic = { ...alphabetTopic, marketplace: { state: "listed" as const } };
  const quiz = { ...alphabetQuiz, marketplace: { state: "listed" as const } };
  await saveContentV2Topic(root, topic);
  await saveContentV2Quiz(root, topic, quiz);
  await saveContentV2Question(root, topic, quiz, {
    schemaVersion: 2,
    id: "letter-a",
    type: "alphabet-letter",
    order: 0,
    status: "reviewed",
    letter: "a",
    uppercase: "A",
    lowercase: "a",
  });
  const before = (await loadContentV2WorkspaceFromFiles(root, { lightweight: false })).content;
  const topicSummary = before.topics[0]!;
  const quizSummary = before.quizzes[0]!;
  const target = { environment: "development", projectId: "project-dev" };
  await writeContentV2TopicPublishState(topicSummary.filePath, {
    schemaVersion: 1,
    targets: {
      [target.projectId]: {
        ...target,
        publishContractVersion: contentV2TopicPublishContractVersion,
        contentHash: topicSummary.localHash,
        marketplaceContentHash: topicSummary.marketplaceLocalHash!,
        publishedAt: "2026-08-17T00:00:00.000Z",
      },
    },
  });
  await writeContentV2QuizPublishState(quizSummary.filePath, {
    schemaVersion: 1,
    targets: {
      [target.projectId]: {
        ...target,
        publishContractVersion: contentV2QuizPublishContractVersion,
        contentHash: quizSummary.localHash,
        publishedAt: "2026-08-17T00:00:00.000Z",
        items: {},
      },
    },
  });

  const after = (await loadContentV2WorkspaceFromFiles(root, {
    lightweight: false,
    projectId: target.projectId,
  })).content;
  assert.deepEqual(marketplaceSyncPlan(after.topics, after.quizzes), []);
  const lightweightAfter = (await loadContentV2WorkspaceFromFiles(root, {
    lightweight: true,
    projectId: target.projectId,
  })).content;
  assert.deepEqual(marketplaceSyncPlan(lightweightAfter.topics, lightweightAfter.quizzes), []);
  assert.equal((await readContentV2TopicPublishState(topicSummary.filePath)).targets[target.projectId]?.contentHash, topicSummary.localHash);
});

test("v2 type registry rejects incompatible parent and child types", () => {
  assert.doesNotThrow(() =>
    assertContentV2Relationship("kid-learning", "alphabet", "quiz"),
  );
  assert.doesNotThrow(() =>
    assertContentV2Relationship("kid-learning", "spelling", "quiz"),
  );
  assert.doesNotThrow(() =>
    assertContentV2Relationship("kid-learning", "pronunciation", "quiz"),
  );
  assert.doesNotThrow(() =>
    assertContentV2Relationship(
      "pronunciation",
      "pronunciation-sound",
      "question",
    ),
  );
  assert.throws(() =>
    assertContentV2Relationship("competition", "alphabet", "quiz"),
  );
  assert.throws(() =>
    assertContentV2Relationship(
      "alphabet",
      "competition-question",
      "question",
    ),
  );
});

test("pronunciation questions support an empty label for the unmarked tone", () => {
  const question = contentV2QuestionSchema.parse({
    schemaVersion: 2,
    id: "q1",
    order: 0,
    status: "pending",
    type: "pronunciation-sound",
    letter: { text: "b", speech: "bờ" },
    tones: [{ text: "" }, { text: "´" }],
    sounds: [{
      sound: { text: "a" },
      forms: [{ text: "ba" }, { text: "bá" }],
    }],
  });

  assert.equal(question.tones[0].text, "");
  assert.throws(() => contentV2QuestionSchema.parse({
    ...question,
    sounds: [{ sound: { text: "" }, forms: [{ text: "ba" }] }],
  }));
});

test("v2 hashes ignore authoring and publishing metadata", () => {
  const first = hashContentV2(sanitizeContentV2Topic(alphabetTopic));
  const second = hashContentV2(
    sanitizeContentV2Topic({
      ...alphabetTopic,
      status: "draft",
      publishedHash: "a".repeat(64),
      publishedAt: "2026-08-06T00:00:00.000Z",
    }),
  );
  assert.equal(first, second);
});

test("v2 publishing excludes editor feedback", () => {
  const runtime = sanitizeContentV2Question({
    schemaVersion: 2,
    id: "q1",
    type: "competition-question",
    order: 0,
    status: "rejected",
    reviewStages: { static: true, dynamic: false },
    text: { en: "Question" },
    assets: [],
    answer: { type: "input", correct: "1" },
    feedback: {
      issues: ["wrong-answer"],
      note: "Editor-only note",
      updatedAt: "2026-08-06T00:00:00.000Z",
    },
    aiInstruction: {
      text: "Preserve the original answer while varying the operands.",
      ignoreImage: true,
      fixTranslation: "static-first",
      updatedAt: "2026-08-06T00:00:00.000Z",
    },
  });
  assert.equal("status" in runtime, false);
  assert.equal("reviewStages" in runtime, false);
  assert.equal("feedback" in runtime, false);
  assert.equal("aiInstruction" in runtime, false);
});

test("v2 publishing preserves a parameterless question reference", () => {
  const runtime = sanitizeContentV2Question({
    schemaVersion: 2,
    id: "q18",
    type: "competition-question",
    order: 17,
    status: "reviewed",
    text: { en: "Referenced question placeholder" },
    assets: [],
    answer: { type: "input", correct: "" },
    authoringMode: "reference",
    reference: { questionNo: 3 },
  });
  assert.equal(runtime.authoringMode, "reference");
  assert.deepEqual(runtime.reference, { questionNo: 3 });
  assert.equal("dynamic" in runtime, false);
});

test("v2 repository persists and loads typed topic content", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-content-v2-"));
  await saveContentV2Topic(root, alphabetTopic);
  await saveContentV2Quiz(root, alphabetTopic, alphabetQuiz);
  await saveContentV2Question(root, alphabetTopic, alphabetQuiz, {
    schemaVersion: 2,
    id: "letter-a",
    type: "alphabet-letter",
    order: 0,
    status: "reviewed",
    letter: "a",
    uppercase: "A",
    lowercase: "a",
  });
  const result = await loadContentV2WorkspaceFromFiles(root);
  assert.equal(result.content.topics.length, 1);
  assert.equal(result.content.quizzes[0]?.questionCount, 1);
  assert.equal(result.content.quizzes[0]?.reviewedQuestionCount, 1);
  assert.equal(result.content.questions[0]?.label, "A a");
  assert.equal(result.content.issues.length, 0);

  const lightweight = await loadContentV2WorkspaceFromFiles(root, { lightweight: true });
  assert.equal(lightweight.content.quizzes[0]?.questionCount, 1);
  assert.equal(lightweight.content.quizzes[0]?.reviewedQuestionCount, 1);
  assert.equal(lightweight.content.questions[0]?.status, "reviewed");
});

test("resolves a migrated quiz source PDF without scanning the repository", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-content-v2-source-pdf-"));
  const sourcePdf = path.join(root, "quizzes", "seamo", "seamo_paper_b_2016_123", "source.pdf");
  await fs.mkdir(path.dirname(sourcePdf), { recursive: true });
  await fs.writeFile(sourcePdf, "%PDF-1.4");

  assert.equal(
    await resolveContentV2QuizSourcePdf(root, "seamo-paper-b", "seamo-paper-b-2016-123"),
    sourcePdf,
  );
});

test("calculates the canonical quiz hash directly from current files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "getgo-content-v2-files-"));
  await saveContentV2Topic(root, alphabetTopic);
  await saveContentV2Quiz(root, alphabetTopic, alphabetQuiz);
  const question = {
    schemaVersion: 2 as const,
    id: "letter-h",
    type: "alphabet-letter" as const,
    order: 0,
    status: "reviewed" as const,
    letter: "H",
    uppercase: "H",
    lowercase: "h",
    pronunciation: "hát",
  };
  await saveContentV2Question(root, alphabetTopic, alphabetQuiz, question);
  await saveContentV2Question(root, alphabetTopic, alphabetQuiz, {
    ...question,
    pronunciation: "hờ",
  });
  const directHash = await calculateContentV2QuizHash(
    root,
    alphabetTopic.id,
    alphabetQuiz.id,
  );
  const reloadedHash = (await loadContentV2WorkspaceFromFiles(root)).content.quizzes[0]?.localHash;

  assert.ok(directHash);
  assert.equal(directHash, reloadedHash);
});

test("builds deterministic question code in published order", () => {
  const question = {
    schemaVersion: 2 as const,
    id: "letter-a",
    type: "alphabet-letter" as const,
    order: 1,
    status: "reviewed" as const,
    letter: "A",
    uppercase: "A",
    lowercase: "a",
    pronunciation: "a",
  };
  const code = buildContentV2QuestionsCode([
    question,
    { ...question, id: "letter-b", order: 0, letter: "B" },
  ]);

  assert.deepEqual(JSON.parse(code), [
    sanitizeContentV2Question({ ...question, id: "letter-b", order: 0, letter: "B" }),
    sanitizeContentV2Question(question),
  ]);
});
