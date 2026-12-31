import { withCleanVietnameseChoices } from "../../quiz-editor/domain/vietnamese-choices.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import {
  assertContentV2Relationship,
  automaticMarketplaceTopicTags,
  contentV2QuizPublishContractVersion,
  contentV2TopicPublishContractVersion,
  contentV2QuestionSchema,
  contentV2QuizSchema,
  contentV2TopicSchema,
  hashContentV2,
  localizedText,
  marketplaceContentAccess,
  sanitizeContentV2Question,
  sanitizeContentV2Quiz,
  sanitizeContentV2Topic,
  sanitizeMarketplaceTopic,
  type ContentV2Question,
  type ContentV2Quiz,
  type ContentV2Topic,
} from "../../../features/topics/domain/content-v2.js";
import type { ContentV2QuestionSummary, ContentV2QuizSummary, ContentV2Snapshot, ContentV2TopicSummary, FileLoadIssue } from "../../../shared/domain/models.js";
import type { ContentV2QuizPublishState, ContentV2TopicPublishState } from "../../../features/topics/domain/content-v2-publish-state.js";
import { parseAlphabetDictionary, parseKidLearningDictionary, reviewedKidLearningDictionary } from "../../quiz-editor/repository/alphabet-dictionary.js";
import { sanitizeVietnamesePronunciationQuestion } from "../../quiz-editor/domain/pronunciation-safety.js";
import { contentTopicsRoot, groupedContentTopics, groupedContentV3Folders } from "./content-source.js";
import { folderManifest, isFolderManifest } from "../domain/content-v3-folder-manifest.js";
import {
  guestPreviewQuizIds,
  withMarketplaceQuizDefaults,
  withMarketplaceTopicDefaults,
} from "../domain/marketplace-default-policy.js";
import { extractContentV2InlineImageAssets } from "./content-v2-inline-assets.js";
import { appendStaticReviewHistory } from "../domain/static-review-history.js";
import { withoutSavedMarks } from "../domain/printed-marks.js";
import { hasCurrentCodexSkillMarker } from "../../ai/domain/bulk-question-generation.js";
import { questionReviewCounts } from "../domain/content-v2-review-summary.js";
import { contextQuestionKind, contextUsage, formatQuestionRange, isContextQuestion } from "../domain/shared-context.js";

const topicIdPattern = /^[a-z][a-z0-9_-]*$/;
const jsonFileCache = new Map<string, { mtimeMs: number; size: number; value: unknown }>();
const assetHashCache = new Map<string, { mtimeMs: number; size: number; hash: string }>();

function sharedDictionaryPath(repositoryPath: string, topicId: string) {
  return path.join(
    contentTopicDirectory(repositoryPath, topicId),
    "resources",
    "dictionary.json",
  );
}

function validateId(value: string, label: string): string {
  if (!topicIdPattern.test(value))
    throw new Error(
      `${label} must use lowercase letters, numbers, hyphens, and underscores.`,
    );
  return value;
}

function contentRoot(repositoryPath: string): string {
  return contentTopicsRoot(repositoryPath);
}

export function contentTopicDirectory(repositoryPath: string, rawTopicId: string): string {
  const topicId = validateId(rawTopicId, "Topic ID");
  const grouped = groupedContentTopics();
  if (!grouped) return path.join(contentRoot(repositoryPath), topicId);
  const directory = grouped.get(topicId);
  if (!directory) throw new Error(`V3 topic ${topicId} was not found.`);
  return directory;
}

export function contentTopicManifestPath(repositoryPath: string, topicId: string): string {
  const node = groupedContentV3Folders()?.topics.get(validateId(topicId, "Topic ID"));
  return node?.manifestPath ?? path.join(contentTopicDirectory(repositoryPath, topicId), "topic.json");
}

export function contentQuizDirectory(repositoryPath: string, topicId: string, quizId: string): string {
  const safeQuizId = validateId(quizId, "Quiz ID");
  const node = groupedContentV3Folders()?.quizzes.get(`${validateId(topicId, "Topic ID")}/${safeQuizId}`);
  return node?.directory ?? path.join(contentTopicDirectory(repositoryPath, topicId), ...(groupedContentV3Folders() ? [] : ["quizzes"]), safeQuizId);
}

export function contentQuizManifestPath(repositoryPath: string, topicId: string, quizId: string): string {
  const node = groupedContentV3Folders()?.quizzes.get(`${validateId(topicId, "Topic ID")}/${validateId(quizId, "Quiz ID")}`);
  return node?.manifestPath ?? path.join(contentQuizDirectory(repositoryPath, topicId, quizId), groupedContentV3Folders() ? "manifest.json" : "quiz.json");
}

function topicQuizNodes(topicId: string) {
  const index = groupedContentV3Folders();
  return index ? [...index.quizzes.values()].filter(node => node.parentTopicId === topicId) : undefined;
}

async function readJson(filePath: string): Promise<unknown> {
  const stat = await fs.stat(filePath);
  const cached = jsonFileCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size)
    return cached.value;
  const raw = JSON.parse(await fs.readFile(filePath, "utf8"));
  const value = isFolderManifest(raw) ? raw.fields : raw;
  jsonFileCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, value });
  return value;
}

const pendingWrites = new Map<string, Promise<void>>();

/** Writes of one file run one after another, each through its own temporary file, so parallel saves cannot collide. */
function writeJson(filePath: string, value: unknown, _safetyChecked = false, expected?: Buffer): Promise<void> {
  const previous = pendingWrites.get(filePath) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(async () => {
    if (expected && !(await fs.readFile(filePath)).equals(expected))
      throw new Error("The question changed after its normalization backup.");
    await writeJsonNow(filePath, value);
  });
  pendingWrites.set(filePath, current);
  void current.finally(() => { if (pendingWrites.get(filePath) === current) pendingWrites.delete(filePath); }).catch(() => undefined);
  return current;
}

async function writeJsonNow(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  const existing = await fs.readFile(filePath, "utf8").then(JSON.parse).catch(() => null);
  const output = isFolderManifest(existing) ? { ...existing, fields: value }
    : path.basename(filePath) === "manifest.json" && value && typeof value === "object"
      ? folderManifest("topicId" in (value as Record<string, unknown>) ? "quiz" : "topic", value as Record<string, unknown>)
      : value;
  await fs.writeFile(temporary, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  await fs.rename(temporary, filePath);
  jsonFileCache.delete(filePath);
}

async function saveMetadataIcon(
  assetsDirectory: string,
  ownerId: string,
  dataUrl: string,
  referenceDirectory = "icons",
): Promise<string> {
  const match =
    /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) throw new Error("The selected icon is not a supported image.");
  const extensions: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
  };
  const extension = extensions[match[1]];
  const basename = `${validateId(ownerId, "Icon owner ID")}-icon`;
  await fs.mkdir(assetsDirectory, { recursive: true });
  await Promise.all(
    Object.values(extensions).map((candidate) =>
      fs.rm(path.join(assetsDirectory, `${basename}.${candidate}`), {
        force: true,
      }),
    ),
  );
  const filename = `${basename}.${extension}`;
  await fs.writeFile(
    path.join(assetsDirectory, filename),
    Buffer.from(match[2], "base64"),
  );
  return `asset:${referenceDirectory}/${filename}`;
}

async function directories(directory: string): Promise<string[]> {
  return (await fs.readdir(directory, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function questionFiles(directory: string): Promise<string[]> {
  return (await fs.readdir(directory, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => path.join(directory, entry.name))
    .sort();
}

export interface LoadedContentV2 {
  content: ContentV2Snapshot;
}

/**
 * Resolves a quiz source PDF through exact, deterministic paths only.
 * Never replace this with a repository walk: Content V2 quizzes may retain the
 * ID of their legacy quiz, whose folder name used underscores instead of dashes.
 */
export async function resolveContentV2QuizSourcePdf(
  repositoryPath: string,
  topicId: string,
  quizId: string,
): Promise<string | null> {
  const safeTopicId = validateId(topicId, "Topic ID");
  const safeQuizId = validateId(quizId, "Quiz ID");
  const legacyContestId = validateId(safeQuizId.split("-")[0], "legacy contest ID");
  const candidates = [
    path.join(contentQuizDirectory(repositoryPath, safeTopicId, safeQuizId), "source.pdf"),
    ...(groupedContentTopics() ? [] : [
      path.join(repositoryPath, "quizzes", legacyContestId, safeQuizId, "source.pdf"),
      path.join(repositoryPath, "quizzes", legacyContestId, safeQuizId.replaceAll("-", "_"), "source.pdf"),
    ]),
  ];
  for (const candidate of candidates) {
    if (await fs.access(candidate).then(() => true).catch(() => false)) return candidate;
  }
  return null;
}

export interface ContentV2Asset {
  reference: string;
  sourcePath: string;
  contentHash: string;
  mimeType: string;
  data: Uint8Array;
}

export async function loadContentV2WorkspaceFromFiles(
  repositoryPath: string,
  options: { lightweight?: boolean; topicId?: string; quizId?: string; includeQuestions?: boolean; includeQuizzes?: boolean; projectId?: string } = {},
): Promise<LoadedContentV2> {
  const loadStartedAt = Date.now();
  const root = contentRoot(repositoryPath);
  console.info("[GetGo Tools][Content files] Loading", { root });
  const topics: ContentV2TopicSummary[] = [];
  const quizzes: ContentV2QuizSummary[] = [];
  const questions: ContentV2QuestionSummary[] = [];
  const issues: FileLoadIssue[] = [];
  const questionKeys = new Set<string>();

  const topicDirectories = options.topicId ? [validateId(options.topicId, "Topic ID")] : groupedContentTopics() ? [...groupedContentTopics()!.keys()] : await directories(root);
  for (const topicDirectoryName of topicDirectories) {
    const topicStartedAt = Date.now();
    const topicDirectory = contentTopicDirectory(repositoryPath, topicDirectoryName);
    const topicFile = contentTopicManifestPath(repositoryPath, topicDirectoryName);
    let topic: ContentV2Topic;
    try {
      topic = contentV2TopicSchema.parse(await readJson(topicFile));
      if (topic.id !== topicDirectoryName)
        throw new Error(
          `Topic ID “${topic.id}” does not match directory “${topicDirectoryName}”.`,
        );
    } catch (cause) {
      issues.push({
        path: path.relative(repositoryPath, topicFile),
        message: cause instanceof Error ? cause.message : String(cause),
      });
      continue;
    }

    const lightweight = options.lightweight === true;
    const topicQuizzes: ContentV2QuizSummary[] = [];
    const quizNodes = topicQuizNodes(topic.id);
    const quizEntries = quizNodes?.map(node => ({ id: node.id, directory: node.directory, manifestPath: node.manifestPath }))
      ?? (await directories(path.join(topicDirectory, "quizzes"))).map(id => ({ id, directory: path.join(topicDirectory, "quizzes", id), manifestPath: path.join(topicDirectory, "quizzes", id, "quiz.json") }));
    // A folder-level overview lists topics only: it counts each topic's quiz
    // folders and never opens a quiz manifest or question file. The topic page
    // loads its own quizzes (and their counts) when it opens.
    const shallow = options.includeQuizzes === false;
    // A quiz route reads only its own quiz folder (`quizId`), not the other quizzes of the topic.
    for (const quizEntry of shallow ? [] : options.quizId ? quizEntries.filter(entry => entry.id === options.quizId) : quizEntries) {
      const quizStartedAt = Date.now();
      const quizDirectoryName = quizEntry.id;
      const quizFile = quizEntry.manifestPath;
      let quiz: ContentV2Quiz;
      try {
        quiz = contentV2QuizSchema.parse(await readJson(quizFile));
        if (quiz.id !== quizDirectoryName)
          throw new Error(
            `Quiz ID “${quiz.id}” does not match directory “${quizDirectoryName}”.`,
          );
        if (quiz.topicId !== topic.id)
          throw new Error(
            `Quiz topicId “${quiz.topicId}” does not match topic “${topic.id}”.`,
          );
        assertContentV2Relationship(topic.type, quiz.type, "quiz");
      } catch (cause) {
        issues.push({
          path: path.relative(repositoryPath, quizFile),
          message: cause instanceof Error ? cause.message : String(cause),
        });
        continue;
      }

      const quizQuestions: Array<{
        record: ContentV2Question;
        summary: ContentV2QuestionSummary;
      }> = [];
      const questionsStartedAt = Date.now();
      const files = await questionFiles(path.join(quizEntry.directory, "questions"));
      for (let offset = 0; offset < files.length; offset += 32) {
        const batch = files.slice(offset, offset + 32);
        const results = await Promise.allSettled(batch.map(file => readJson(file)));
        for (const [index, result] of results.entries()) {
        const questionFile = batch[index];
        try {
          if (result.status === "rejected") throw result.reason;
          const question = contentV2QuestionSchema.parse(
            result.value,
          );
          assertContentV2Relationship(quiz.type, question.type, "question");
          const key = `${topic.id}/${quiz.id}/${question.id}`;
          if (questionKeys.has(key))
            throw new Error(
              `Question ID “${question.id}” occurs more than once.`,
            );
          questionKeys.add(key);
          quizQuestions.push({
            record: question,
            summary: {
              key,
              topicId: topic.id,
              quizId: quiz.id,
              id: question.id,
              src: question.src,
              type: question.type,
              order: question.order,
              status: question.status,
              filePath: questionFile,
              localHash: lightweight
                ? ""
                : hashContentV2(sanitizeContentV2Question(question)),
              label:
                question.type === "alphabet-letter"
                  ? `${question.uppercase} ${question.lowercase}`
                  : question.type === "competition-question"
                    ? Array.isArray(question.text.en)
                      ? question.text.en.join(" ")
                      : question.text.en
                    : question.title ?? `Pronunciation ${question.letter.text}`,
              ...(question.type === "competition-question"
                ? {
                    category: question.category,
                    hasImages: question.assets.length > 0,
                    dynamic: Boolean(question.dynamic),
                    aiGenerated: hasCurrentCodexSkillMarker(question.dynamic?.paramsGeneratorTs),
                    ...(question.syncIgnored ? { syncIgnored: true as const } : {}),
                  }
                : {}),
            },
          });
        } catch (cause) {
          issues.push({
            path: path.relative(repositoryPath, questionFile),
            message: cause instanceof Error ? cause.message : String(cause),
          });
        }
      }
      }
      quizQuestions.sort(
        (left, right) =>
          left.record.order - right.record.order ||
          left.record.id.localeCompare(right.record.id),
      );
      if (options.includeQuestions !== false)
        questions.push(...quizQuestions.map((item) => item.summary));
      const questionsDurationMs = Date.now() - questionsStartedAt;
      let resources: Record<string, unknown> = {};
      const resourcesStartedAt = Date.now();
      if (
        !lightweight &&
        (quiz.type === "alphabet" || quiz.type === "spelling")
      ) {
        const dictionaryPath = sharedDictionaryPath(repositoryPath, topic.id);
        try {
          resources = {
            dictionary: parseKidLearningDictionary(
              await readJson(dictionaryPath),
            ),
          };
        } catch (cause) {
          issues.push({
            path: path.relative(repositoryPath, dictionaryPath),
            message: cause instanceof Error ? cause.message : String(cause),
          });
        }
      }
      const resourcesDurationMs = Date.now() - resourcesStartedAt;
      let assetHashes: Array<{ reference: string; contentHash: string }> = [];
      const assetsStartedAt = Date.now();
      try {
        if (lightweight) {
          assetHashes = [];
        } else {
          assetHashes = (
            await loadContentV2Assets(repositoryPath, topic.id, quiz.id, {
              quiz,
              questions: quizQuestions.map((item) => item.record),
              resources,
            }, false)
          ).map((asset) => ({
            reference: asset.reference,
            contentHash: asset.contentHash,
          }));
        }
      } catch (cause) {
        issues.push({
          path: path.relative(repositoryPath, quizFile),
          message: cause instanceof Error ? cause.message : String(cause),
        });
      }
      const assetsDurationMs = Date.now() - assetsStartedAt;
      const targetPublishState = options.projectId
        ? (await readContentV2QuizPublishState(quizFile)).targets[options.projectId]
        : undefined;
      const localHash = lightweight
        ? targetPublishState?.dirty
          ? "local-files-changed"
          : targetPublishState && targetPublishState.publishContractVersion !== contentV2QuizPublishContractVersion
          ? `publish-contract-v${contentV2QuizPublishContractVersion}`
          : targetPublishState?.contentHash ?? quiz.publishedHash ?? ""
        : hashContentV2({
            publishContractVersion: contentV2QuizPublishContractVersion,
            quiz: sanitizeContentV2Quiz(quiz),
            resolvedMarketplaceAccess: marketplaceContentAccess(
              quiz.marketplace,
              marketplaceContentAccess(topic.marketplace),
            ),
            questions: quizQuestions.map((item) =>
              sanitizeContentV2Question(item.record),
            ),
            resources,
            assets: assetHashes,
          });
      // Questions the sync leaves out are not counted, reviewed or not.
      const countedQuestions = quizQuestions.filter(({ record }) => questionReviewCounts(record).total > 0);
      const summary: ContentV2QuizSummary = {
        key: `${topic.id}/${quiz.id}`,
        topicId: topic.id,
        id: quiz.id,
        src: quiz.src,
        type: quiz.type,
        title: quiz.title,
        icon: quiz.icon,
        sharedCode: quiz.sharedCode,
        description: quiz.description,
        status: quiz.status,
        order: quiz.order,
        filePath: quizFile,
        hasSourcePdf: options.topicId
          ? Boolean(await resolveContentV2QuizSourcePdf(repositoryPath, topic.id, quiz.id))
          : false,
        localHash,
        publishedHash: options.projectId
          ? targetPublishState?.contentHash ?? null
          : quiz.publishedHash ?? null,
        publishedAt: options.projectId
          ? targetPublishState?.publishedAt ?? null
          : quiz.publishedAt ?? null,
        publishContractStale: Boolean(
          targetPublishState
          && targetPublishState.publishContractVersion !== contentV2QuizPublishContractVersion,
        ),
        publishStateDirty: targetPublishState?.dirty === true,
        marketplace: quiz.marketplace,
        questionCount: countedQuestions.length,
        reviewedQuestionCount: countedQuestions.filter(
          (item) => item.record.status === "reviewed",
        ).length,
        ...(quiz.type === "competition-paper" ? {
          staticReviewedQuestionCount: quizQuestions.filter(({ record }) =>
            record.type === "competition-question" && questionReviewCounts(record).static > 0).length,
          dynamicReviewedQuestionCount: quizQuestions.filter(({ record }) =>
            record.type === "competition-question" && questionReviewCounts(record).dynamic > 0).length,
        } : {}),
        dynamic: quizQuestions.some((item) =>
          item.record.type === "competition-question"
          && (item.record.authoringMode === "advanced-dynamic" || Boolean(item.record.dynamic)),
        ),
        deprecated: quiz.deprecated === true,
        ...(quiz.type === "competition-paper"
          ? { grade: quiz.grade, round: quiz.round, year: quiz.year, supportedLanguages: quiz.supportedLanguages }
          : { language: quiz.language, supportedLanguages: [quiz.language] }),
      };
      quizzes.push(summary);
      topicQuizzes.push(summary);
      const quizDurationMs = Date.now() - quizStartedAt;
      // Keep startup diagnostics useful without printing hundreds of routine
      // quiz entries (and making the measured startup itself slower).
      if (quizDurationMs >= 100) {
        console.info("[GetGo Tools][Content files] Slow quiz load", {
          topicId: topic.id,
          quizId: quiz.id,
          questions: quizQuestions.length,
          assets: assetHashes.length,
          questionsDurationMs,
          resourcesDurationMs,
          assetsDurationMs,
          durationMs: quizDurationMs,
        });
      }
    }
    topicQuizzes.sort(
      (left, right) =>
        left.order - right.order || left.id.localeCompare(right.id),
    );
    const targetTopicPublishState = options.projectId
      ? (await readContentV2TopicPublishState(topicFile)).targets[options.projectId]
      : undefined;
    const topicAssets = lightweight || topic.type !== "kid-learning"
      ? []
      : await loadContentV2TopicAssets(repositoryPath, topic, false);
    topics.push({
      id: topic.id,
      parentTopicId: groupedContentV3Folders()?.topics.get(topic.id)?.parentTopicId,
      folderConfiguration: groupedContentV3Folders()?.topics.get(topic.id)?.configuration,
      src: topic.src,
      type: topic.type,
      title: localizedText(topic.title),
      localizedTitle: topic.title,
      icon: topic.icon,
      description: localizedText(topic.description),
      localizedDescription: topic.description,
      subjects: topic.subjects.length ? topic.subjects : topic.type === "competition" ? [topic.subject] : topic.marketplace?.subjects ?? [],
      grades: topic.grades.length ? topic.grades : topic.type === "competition" ? [...new Set(topic.gradeGroups.flatMap(group => group.grades))].sort((a, b) => a - b) : [],
      status: topic.status,
      order: topic.order,
      filePath: topicFile,
      localHash: lightweight
        ? targetTopicPublishState?.dirty
          ? "local-files-changed"
          : targetTopicPublishState && topic.type === "kid-learning" && targetTopicPublishState.publishContractVersion !== contentV2TopicPublishContractVersion
          ? `publish-contract-v${contentV2TopicPublishContractVersion}`
          : targetTopicPublishState?.contentHash ?? topic.publishedHash ?? ""
        : hashContentV2({
        topic: sanitizeContentV2Topic(topic),
        quizzes: topicQuizzes.map((quiz) => ({
          id: quiz.id,
          type: quiz.type,
          order: quiz.order,
        })),
        ...(topic.type === "kid-learning" ? {
          publishContractVersion: contentV2TopicPublishContractVersion,
          assets: topicAssets.map((asset) => ({
            reference: asset.reference,
            contentHash: asset.contentHash,
          })),
        } : {}),
        }),
      publishedHash: options.projectId
        ? targetTopicPublishState?.contentHash ?? null
        : topic.publishedHash ?? null,
      publishedAt: options.projectId
        ? targetTopicPublishState?.publishedAt ?? null
        : topic.publishedAt ?? null,
      quizCount: shallow ? quizEntries.length : topicQuizzes.length,
      ...(shallow ? {} : {
        questionCount: topicQuizzes.reduce((total, quiz) => total + quiz.questionCount, 0),
        staticReviewedQuestionCount: topicQuizzes.reduce(
          (total, quiz) => total + (quiz.staticReviewedQuestionCount ?? quiz.reviewedQuestionCount),
          0,
        ),
        dynamicReviewedQuestionCount: topicQuizzes.reduce(
          (total, quiz) => total + (quiz.dynamicReviewedQuestionCount ?? quiz.reviewedQuestionCount),
          0,
        ),
      }),
      marketplace: topic.marketplace,
      marketplaceLocalHash: hashContentV2(sanitizeMarketplaceTopic(topic)),
      marketplacePublishedHash: options.projectId
        ? targetTopicPublishState?.marketplaceContentHash ?? null
        : typeof topic.marketplace?.publishedHash === "string" ? topic.marketplace.publishedHash : null,
      marketplacePublishedAt: options.projectId
        ? targetTopicPublishState?.publishedAt ?? null
        : typeof topic.marketplace?.publishedAt === "string" ? topic.marketplace.publishedAt : null,
      ...(topic.type === "competition"
        ? {
            contestId: topic.contestId,
            subject: topic.subject,
            rounds: topic.rounds.map(round => ({ ...round, title: localizedText(round.title), localizedTitle: round.title })),
            gradeGroups: topic.gradeGroups.map(group => ({ ...group, title: localizedText(group.title), localizedTitle: group.title })),
          }
        : {
            supportedLanguages: topic.supportedLanguages,
            recommendedAgeRange: topic.recommendedAgeRange,
          }),
    });
    console.info("[GetGo Tools][Content files] Topic loaded", {
      topicId: topic.id,
      quizzes: topicQuizzes.length,
      durationMs: Date.now() - topicStartedAt,
    });
  }

  topics.sort(
    (left, right) =>
      left.order - right.order || left.id.localeCompare(right.id),
  );
  quizzes.sort(
    (left, right) =>
      left.topicId.localeCompare(right.topicId) ||
      left.order - right.order ||
      left.id.localeCompare(right.id),
  );
  questions.sort(
    (left, right) =>
      left.topicId.localeCompare(right.topicId) ||
      left.quizId.localeCompare(right.quizId) ||
      left.order - right.order ||
      left.id.localeCompare(right.id),
  );
  console.info("[GetGo Tools][Content files] Loaded", {
    topics: topics.length,
    quizzes: quizzes.length,
    questions: questions.length,
    issues: issues.length,
    durationMs: Date.now() - loadStartedAt,
  });
  return {
    content: { topics, quizzes, questions, issues },
  };
}

/** One topic folder. With `quizId`, only that quiz and its questions: the topic summary then counts that quiz alone. */
export function loadContentV2TopicFolder(
  repositoryPath: string,
  topicId: string,
  options: { lightweight?: boolean; projectId?: string; quizId?: string } = {},
): Promise<LoadedContentV2> {
  return loadContentV2WorkspaceFromFiles(repositoryPath, {
    topicId,
    quizId: options.quizId,
    lightweight: options.lightweight ?? true,
    projectId: options.projectId,
  });
}

/** Returns topic and quiz summaries with review counts, omitting individual question summaries. */
export function loadContentV2TopicsOverview(repositoryPath: string, projectId?: string): Promise<LoadedContentV2> {
  return loadContentV2WorkspaceFromFiles(repositoryPath, {
    lightweight: true,
    includeQuestions: false,
    projectId,
  });
}

/**
 * Content V3 folder overview: every topic with its quiz-folder count, and no
 * quiz or question files. Question and review counts arrive per topic when its
 * page loads that topic's folder.
 */
export function loadContentV3FolderOverview(repositoryPath: string): Promise<LoadedContentV2> {
  return loadContentV2WorkspaceFromFiles(repositoryPath, {
    lightweight: true,
    includeQuestions: false,
    includeQuizzes: false,
  });
}

export async function saveContentV2Topic(
  repositoryPath: string,
  value: unknown,
): Promise<ContentV2Topic> {
  const rawTopic = value as { id?: unknown; icon?: unknown };
  const normalizedTopic =
    typeof rawTopic?.icon === "string" &&
    rawTopic.icon.startsWith("data:image/")
      ? {
          ...(value as Record<string, unknown>),
          icon: await saveMetadataIcon(
            path.join(
              contentTopicDirectory(repositoryPath, validateId(String(rawTopic.id), "Topic ID")),
              "assets",
              "icons",
            ),
            "topic",
            rawTopic.icon,
          ),
        }
      : value;
  let topic = contentV2TopicSchema.parse(normalizedTopic);
  const filePath = path.join(
    contentTopicDirectory(repositoryPath, validateId(topic.id, "Topic ID")),
    groupedContentV3Folders() ? "manifest.json" : "topic.json",
  );
  const existing = await readJson(filePath)
    .then((source) => contentV2TopicSchema.parse(source))
    .catch(() => null);
  if (!existing) topic = withMarketplaceTopicDefaults(topic);
  const previousAutomaticTags = new Set(
    automaticMarketplaceTopicTags(existing?.title).map((tag) => tag.toLocaleLowerCase()),
  );
  const manualTags = (topic.marketplace?.tags ?? []).filter(
    (tag) => !previousAutomaticTags.has(tag.toLocaleLowerCase()),
  );
  const normalizedTags = new Map<string, string>();
  for (const tag of [...automaticMarketplaceTopicTags(topic.title), ...manualTags])
    normalizedTags.set(tag.toLocaleLowerCase(), tag);
  topic = {
    ...topic,
    marketplace: { ...topic.marketplace, tags: [...normalizedTags.values()] },
  } as ContentV2Topic;
  const contentChanged = Boolean(existing && hashContentV2(sanitizeContentV2Topic(existing)) !== hashContentV2(sanitizeContentV2Topic(topic)));
  const accessChanged = Boolean(existing
    && marketplaceContentAccess(existing.marketplace) !== marketplaceContentAccess(topic.marketplace));
  if (contentChanged) {
    const { publishedHash: _publishedHash, publishedAt: _publishedAt, ...changed } = topic;
    topic = changed as ContentV2Topic;
  }
  await writeJson(filePath, topic);
  if (contentChanged) await markTopicPublishStateDirty(filePath);
  // Quiz documents and public summaries store resolved access. Changing the
  // topic access therefore invalidates every inherited quiz publication.
  if (accessChanged) await invalidateTopicQuizPublishStates(repositoryPath, topic.id);
  return topic;
}

export async function loadContentV2Topic(
  repositoryPath: string,
  topicId: string,
): Promise<ContentV2Topic> {
  return contentV2TopicSchema.parse(
    await readJson(
      contentTopicManifestPath(repositoryPath, topicId),
    ),
  );
}

export async function patchContentV2TopicMarketplacePolicy(
  repositoryPath: string,
  topicId: string,
  patch: { preview?: boolean; experimental?: boolean; pricing?: { type: "subscription"; currency: "VND" } },
): Promise<ContentV2Topic> {
  const filePath = contentTopicManifestPath(repositoryPath, topicId);
  const raw = await readJson(filePath) as Record<string, unknown>;
  const currentMarketplace = raw.marketplace && typeof raw.marketplace === "object"
    ? raw.marketplace as Record<string, unknown>
    : {};
  const nextRaw = { ...raw, marketplace: { ...currentMarketplace, ...patch } };
  const previous = contentV2TopicSchema.parse(raw);
  const next = contentV2TopicSchema.parse(nextRaw);
  await writeJson(filePath, nextRaw);
  await markTopicPublishStateDirty(filePath);
  if (marketplaceContentAccess(previous.marketplace) !== marketplaceContentAccess(next.marketplace))
    await invalidateTopicQuizPublishStates(repositoryPath, topicId);
  return next;
}

export async function loadContentV2Quiz(
  repositoryPath: string,
  topicId: string,
  quizId: string,
): Promise<ContentV2Quiz> {
  return contentV2QuizSchema.parse(
    await readJson(
      contentQuizManifestPath(repositoryPath, topicId, quizId),
    ),
  );
}

export async function markContentV2QuizDeprecated(repositoryPath: string, topicId: string, quizId: string): Promise<void> {
  const filePath = contentQuizManifestPath(repositoryPath, topicId, quizId);
  const raw = await readJson(filePath) as Record<string, unknown>;
  const quiz = contentV2QuizSchema.parse(raw);
  if (quiz.type !== "competition-paper" || quiz.id !== quizId || quiz.topicId !== topicId)
    throw new Error("The original competition quiz could not be verified.");
  if (quiz.deprecated) return;
  await writeJson(filePath, { ...raw, deprecated: true });
}

export async function patchContentV2QuizMarketplacePolicy(
  repositoryPath: string,
  topicId: string,
  quizId: string,
  patch: { preview?: boolean; inheritPricing?: boolean; pricing?: { type: "free"; currency: "VND" } },
): Promise<ContentV2Quiz> {
  const filePath = contentQuizManifestPath(repositoryPath, topicId, quizId);
  const raw = await readJson(filePath) as Record<string, unknown>;
  const marketplace = raw.marketplace && typeof raw.marketplace === "object"
    ? { ...raw.marketplace as Record<string, unknown> }
    : {};
  if (patch.preview !== undefined) marketplace.preview = patch.preview;
  if (patch.inheritPricing) delete marketplace.pricing;
  else if (patch.pricing) marketplace.pricing = patch.pricing;
  const nextRaw = { ...raw, marketplace };
  const next = contentV2QuizSchema.parse(nextRaw);
  await writeJson(filePath, nextRaw);
  await markQuizPublishStateDirty(filePath);
  return next;
}

export async function loadContentV2Question(
  repositoryPath: string,
  topicId: string,
  quizId: string,
  questionId: string,
): Promise<ContentV2Question> {
  const quizDirectory = contentQuizDirectory(repositoryPath, topicId, quizId);
  const normalized = await extractContentV2InlineImageAssets(
    await readJson(path.join(quizDirectory, "questions", `${validateId(questionId, "Question ID")}.json`)),
    path.join(quizDirectory, "assets"),
  );
  return contentV2QuestionSchema.parse(normalized.value);
}

async function quizCompetitionQuestions(repositoryPath: string, topicId: string, quizId: string) {
  const files = await questionFiles(path.join(contentQuizDirectory(repositoryPath, topicId, quizId), "questions"));
  const questions = await Promise.all(files.map(async file => contentV2QuestionSchema.parse(await readJson(file))));
  return questions.filter(question => question.type === "competition-question")
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

/**
 * Adds an empty context question just before `beforeQuestionId`, with an order between that question and the one
 * before it, so no question is renumbered (see shared-context.ts).
 */
export async function createContentV2ContextQuestion(
  repositoryPath: string,
  topic: ContentV2Topic,
  quiz: ContentV2Quiz,
  beforeQuestionId: string,
): Promise<ContentV2Question> {
  if (quiz.type !== "competition-paper") throw new Error("Context questions are available in competition quizzes only.");
  const questions = await quizCompetitionQuestions(repositoryPath, topic.id, quiz.id);
  const index = questions.findIndex(question => question.id === beforeQuestionId);
  if (index < 0) throw new Error(`Question ${beforeQuestionId} was not found.`);
  if (isContextQuestion(questions[index])) throw new Error("A context question cannot be placed before another context.");
  const next = questions[index].order;
  const previous = index > 0 ? questions[index - 1].order : Math.min(0, next - 1);
  const ids = new Set(questions.map(question => question.id));
  let number = 1;
  while (ids.has(`ctx-${number}`)) number += 1;
  return saveContentV2Question(repositoryPath, topic, quiz, {
    schemaVersion: 2,
    id: `ctx-${number}`,
    order: (previous + next) / 2,
    type: "competition-question",
    kind: contextQuestionKind,
    status: "pending",
    text: { en: "" },
    assets: [],
    answer: {},
  });
}

/** Refuses to delete a context question that other questions still use. */
export async function assertContextQuestionUnused(
  repositoryPath: string,
  topicId: string,
  quizId: string,
  questionId: string,
): Promise<void> {
  const users = contextUsage(await quizCompetitionQuestions(repositoryPath, topicId, quizId)).get(questionId) ?? [];
  if (users.length)
    throw new Error(`This context is still used by question ${formatQuestionRange(users)}. Remove it from those questions first.`);
}

export async function loadContentV2QuizResources(
  repositoryPath: string,
  topicId: string,
  quiz: ContentV2Quiz,
): Promise<Record<string, unknown>> {
  if (quiz.type !== "alphabet" && quiz.type !== "spelling") return {};
  const dictionaryPath = sharedDictionaryPath(repositoryPath, topicId);
  return {
    dictionary: reviewedKidLearningDictionary(parseKidLearningDictionary(await readJson(dictionaryPath))),
  };
}

export async function loadContentV2TopicDictionary(
  repositoryPath: string,
  topicId: string,
) {
  return parseKidLearningDictionary(
    await readJson(sharedDictionaryPath(repositoryPath, topicId)),
  );
}

export async function loadContentV2TopicAssets(
  repositoryPath: string,
  topic: ContentV2Topic,
  includeData = true,
): Promise<ContentV2Asset[]> {
  const topicResources = topic.type === "kid-learning"
    ? { dictionary: await loadContentV2TopicDictionary(repositoryPath, topic.id) }
    : {};
  return loadContentV2Assets(repositoryPath, topic.id, undefined, { topic, topicResources }, includeData);
}

export async function saveContentV2TopicDictionary(
  repositoryPath: string,
  topicId: string,
  value: unknown,
) {
  const dictionary = parseKidLearningDictionary(value);
  await writeJson(sharedDictionaryPath(repositoryPath, topicId), dictionary);
  await invalidateTopicQuizPublishStates(repositoryPath, topicId);
  return dictionary;
}

export async function saveContentV2QuizDictionary(
  repositoryPath: string,
  topicId: string,
  quiz: ContentV2Quiz,
  value: unknown,
) {
  if (quiz.type !== "alphabet" && quiz.type !== "spelling")
    throw new Error("Only alphabet and spelling quizzes have dictionaries.");
  const dictionary = parseAlphabetDictionary(value);
  const dictionaryPath = sharedDictionaryPath(repositoryPath, topicId);
  const shared = parseKidLearningDictionary(await readJson(dictionaryPath));
  const available = new Set(shared.entries.map((entry) => entry.id));
  const claimed = new Set<string>();
  const normalized = (text: string) =>
    text.trim().toLocaleLowerCase(quiz.language);
  const translations = new Map(
    shared.entries.flatMap((entry) => {
      const translation = entry.translations[quiz.language];
      return translation
        ? [[normalized(translation.text), entry] as const]
        : [];
    }),
  );
  for (const entry of shared.entries) delete entry.translations[quiz.language];
  for (const word of dictionary.words) {
    const existing =
      translations.get(normalized(word.text)) ??
      shared.entries.find(
        (entry) =>
          !claimed.has(entry.id) && entry.image && entry.image === word.image,
      );
    const base =
      normalized(word.text)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "word";
    let id = existing?.id ?? base;
    for (let suffix = 2; available.has(id) && !existing; suffix += 1)
      id = `${base}-${suffix}`;
    const target = existing ?? {
      id,
      minimumAge: word.minimumAge,
      translations: {},
    };
    if (!existing) {
      available.add(id);
      shared.entries.push(target);
    }
    claimed.add(target.id);
    target.minimumAge = word.minimumAge;
    if (word.image) target.image = word.image;
    const { image: _image, minimumAge: _minimumAge, ...localizedWord } = word;
    target.translations[quiz.language] = localizedWord;
  }
  shared.entries = shared.entries.filter(
    (entry) => Object.keys(entry.translations).length > 0,
  );
  await writeJson(dictionaryPath, shared);
  await invalidateTopicQuizPublishStates(repositoryPath, topicId);
  return dictionary;
}

function collectAssetReferences(
  value: unknown,
  references = new Set<string>(),
): Set<string> {
  if (typeof value === "string" && value.startsWith("asset:"))
    references.add(`asset:${imageAssetPath(value)}`);
  else if (typeof value === "string") {
    for (const reference of inlineImageAssetReferences(value)) references.add(`asset:${imageAssetPath(reference)}`);
  } else if (Array.isArray(value))
    for (const item of value) collectAssetReferences(item, references);
  else if (value && typeof value === "object")
    for (const item of Object.values(value as Record<string, unknown>))
      collectAssetReferences(item, references);
  return references;
}

export async function loadContentV2Assets(
  repositoryPath: string,
  topicId: string,
  quizId: string | undefined,
  content: unknown,
  includeData = true,
): Promise<ContentV2Asset[]> {
  const topicDirectory = contentTopicDirectory(repositoryPath, topicId);
  const quizDirectory = quizId
    ? contentQuizDirectory(repositoryPath, topicId, quizId)
    : null;
  const mimeTypes: Record<string, string> = {
    ".avif": "image/avif",
    ".gif": "image/gif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
  };
  const result: ContentV2Asset[] = [];
  for (const reference of [...collectAssetReferences(content)].sort()) {
    const relativeAsset = reference.slice("asset:".length);
    if (
      !relativeAsset ||
      path.isAbsolute(relativeAsset) ||
      relativeAsset.split(/[\\/]/).includes("..")
    )
      throw new Error(`Invalid asset reference: ${reference}.`);
    const candidates = [
      ...(quizDirectory ? [path.resolve(quizDirectory, "assets", relativeAsset)] : []),
      path.resolve(topicDirectory, "assets", relativeAsset),
    ];
    let sourcePath: string | null = null;
    for (const candidate of candidates) {
      if (
        await fs
          .access(candidate)
          .then(() => true)
          .catch(() => false)
      ) {
        sourcePath = candidate;
        break;
      }
    }
    if (!sourcePath)
      throw new Error(
        `Asset ${reference} was not found in the quiz or topic assets folder.`,
      );
    const mimeType = mimeTypes[path.extname(sourcePath).toLowerCase()];
    if (!mimeType)
      throw new Error(`Asset ${reference} has an unsupported file type.`);
    const stat = await fs.stat(sourcePath);
    const cached = assetHashCache.get(sourcePath);
    let data: Uint8Array;
    let contentHash: string;
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      contentHash = cached.hash;
      data = includeData ? await fs.readFile(sourcePath) : new Uint8Array();
    } else {
      const bytes = await fs.readFile(sourcePath);
      contentHash = createHash("sha256").update(bytes).digest("hex");
      assetHashCache.set(sourcePath, { mtimeMs: stat.mtimeMs, size: stat.size, hash: contentHash });
      data = includeData ? bytes : new Uint8Array();
    }
    result.push({
      reference,
      sourcePath,
      contentHash,
      mimeType,
      data,
    });
  }
  return result;
}

/** Reads the current quiz files and calculates the hash without retaining
 * quiz, question, dictionary, or asset contents in memory. */
export async function calculateContentV2QuizHash(
  repositoryPath: string,
  topicId: string,
  quizId: string,
): Promise<string> {
  const topic = await loadContentV2Topic(repositoryPath, topicId);
  const quiz = await loadContentV2Quiz(repositoryPath, topicId, quizId);
  const questionDirectory = path.join(
    contentQuizDirectory(repositoryPath, topicId, quizId),
    "questions",
  );
  const questions = await Promise.all(
    (await questionFiles(questionDirectory)).map(async (filePath) =>
      contentV2QuestionSchema.parse(await readJson(filePath)),
    ),
  );
  questions.sort(
    (left, right) =>
      left.order - right.order || left.id.localeCompare(right.id),
  );
  const resources = await loadContentV2QuizResources(
    repositoryPath,
    topicId,
    quiz,
  );
  const assets = (
    await loadContentV2Assets(repositoryPath, topicId, quizId, {
      quiz,
      questions,
      resources,
    }, false)
  ).map((asset) => ({
    reference: asset.reference,
    contentHash: asset.contentHash,
  }));
  return hashContentV2({
    publishContractVersion: contentV2QuizPublishContractVersion,
    quiz: sanitizeContentV2Quiz(quiz),
    resolvedMarketplaceAccess: marketplaceContentAccess(
      quiz.marketplace,
      marketplaceContentAccess(topic.marketplace),
    ),
    questions: questions.map(sanitizeContentV2Question),
    resources,
    assets,
  });
}

export async function saveContentV2Quiz(
  repositoryPath: string,
  topic: ContentV2Topic,
  value: unknown,
): Promise<ContentV2Quiz> {
  const rawQuiz = value as { id?: unknown; icon?: unknown };
  const normalizedQuiz =
    typeof rawQuiz?.icon === "string" && rawQuiz.icon.startsWith("data:image/")
      ? {
          ...(value as Record<string, unknown>),
          icon: await saveMetadataIcon(
            path.join(contentTopicDirectory(repositoryPath, topic.id), "assets", "icons"),
            validateId(String(rawQuiz.id), "Quiz ID"),
            rawQuiz.icon,
          ),
        }
      : value;
  const parsedQuiz = contentV2QuizSchema.parse(normalizedQuiz);
  if (parsedQuiz.topicId !== topic.id)
    throw new Error("Quiz topicId does not match its parent topic.");
  assertContentV2Relationship(topic.type, parsedQuiz.type, "quiz");
  const existingNode = groupedContentV3Folders()?.quizzes.get(`${topic.id}/${parsedQuiz.id}`);
  const directory = existingNode?.directory ?? path.join(
    contentTopicDirectory(repositoryPath, topic.id),
    ...(groupedContentV3Folders() ? [] : ["quizzes"]),
    validateId(parsedQuiz.id, "Quiz ID"),
  );
  const filePath = existingNode?.manifestPath ?? path.join(directory, groupedContentV3Folders() ? "manifest.json" : "quiz.json");
  const existingQuiz = await readJson(filePath)
    .then((source) => contentV2QuizSchema.parse(source))
    .catch(() => null);
  const normalizedStoredQuiz = existingQuiz ? parsedQuiz : withMarketplaceQuizDefaults(parsedQuiz);
  const { publishedHash: _publishedHash, publishedAt: _publishedAt, ...quiz } = normalizedStoredQuiz;
  const contentChanged = !existingQuiz ||
    hashContentV2(sanitizeContentV2Quiz(existingQuiz)) !== hashContentV2(sanitizeContentV2Quiz(quiz));
  await writeJson(filePath, quiz);
  if (contentChanged) await markQuizPublishStateDirty(filePath);
  if (quiz.type === "alphabet" || quiz.type === "spelling") {
    const dictionaryPath = sharedDictionaryPath(repositoryPath, topic.id);
    if (
      !(await fs
        .access(dictionaryPath)
        .then(() => true)
        .catch(() => false))
    )
      await writeJson(dictionaryPath, { schemaVersion: 2, entries: [] });
  }
  return quiz;
}

export async function reconcileContentV2GuestPreview(
  repositoryPath: string,
  topicId: string,
  preferredQuizId?: string,
): Promise<{ selectedQuizId?: string; selectedQuizIds: string[]; changedQuizIds: string[] }> {
  const quizIds = topicQuizNodes(topicId)?.map(node => node.id)
    ?? await directories(path.join(contentTopicDirectory(repositoryPath, topicId), "quizzes"));
  const records = await Promise.all(quizIds.map(async (quizId) => {
    const quiz = await loadContentV2Quiz(repositoryPath, topicId, quizId);
    const questionsRoot = path.join(contentQuizDirectory(repositoryPath, topicId, quizId), "questions");
    const questionFiles = (await fs.readdir(questionsRoot, { withFileTypes: true }).catch(() => []))
      .filter((item) => item.isFile() && item.name.endsWith(".json"));
    const questions = await Promise.all(questionFiles.map((item) =>
      loadContentV2Question(repositoryPath, topicId, quiz.id, item.name.slice(0, -5))));
    return {
      quiz,
      questionCount: questions.length,
      reviewedQuestionCount: questions.filter((question) => question.status === "reviewed").length,
    };
  }));
  const selectedQuizIds = guestPreviewQuizIds(records.map(({ quiz, ...counts }) => ({
    id: quiz.id,
    order: quiz.order,
    preview: quiz.marketplace?.preview === true,
    ...counts,
  })));
  if (preferredQuizId && !selectedQuizIds.includes(preferredQuizId)) {
    const preferred = records.find(({ quiz }) => quiz.id === preferredQuizId);
    if (preferred) selectedQuizIds.push(preferredQuizId);
  }
  const selected = new Set(selectedQuizIds);
  const changedQuizIds: string[] = [];
  for (const { quiz } of records) {
    const preview = selected.has(quiz.id);
    if ((quiz.marketplace?.preview === true) === preview) continue;
    await patchContentV2QuizMarketplacePolicy(repositoryPath, topicId, quiz.id, { preview });
    changedQuizIds.push(quiz.id);
  }
  return { selectedQuizId: selectedQuizIds[0], selectedQuizIds, changedQuizIds };
}

export async function saveContentV2Question(
  repositoryPath: string,
  topic: ContentV2Topic,
  quiz: ContentV2Quiz,
  value: unknown,
  normalizationBackup?: Buffer,
  options: { keepReview?: boolean } = {},
): Promise<ContentV2Question> {
  if (quiz.topicId !== topic.id)
    throw new Error("Quiz does not belong to the selected topic.");
  const quizDirectory = contentQuizDirectory(repositoryPath, topic.id, quiz.id);
  const normalized = await extractContentV2InlineImageAssets(
    value,
    path.join(quizDirectory, "assets"),
  );
  const parsedQuestion = contentV2QuestionSchema.parse(normalized.value);
  let question = contentV2QuestionSchema.parse(sanitizeVietnamesePronunciationQuestion(parsedQuestion));
  assertContentV2Relationship(quiz.type, question.type, "question");
  const filePath = path.join(
    quizDirectory,
    "questions",
    `${validateId(question.id, "Question ID")}.json`,
  );
  const existing = (await fs
    .readFile(filePath, "utf8")
    .then(JSON.parse)
    .catch(() => null)) as ({ type?: unknown } & Record<string, unknown>) | null;
  if (existing?.type && existing.type !== question.type)
    throw new Error("A question type cannot be changed after creation.");
  if (question.type === "competition-question") {
    question = { ...question, text: withoutSavedMarks(question.text, question.marks), answer: withCleanVietnameseChoices(question.answer) };
    const parsedExisting = existing ? contentV2QuestionSchema.parse(existing) : null;
    const previous = parsedExisting?.type === "competition-question" ? parsedExisting : null;
    question = appendStaticReviewHistory(previous, question, undefined, options.keepReview);
  }
  const contentChanged = !existing || hashContentV2(
    sanitizeContentV2Question(contentV2QuestionSchema.parse(existing)),
  ) !== hashContentV2(sanitizeContentV2Question(question));
  await writeJson(filePath, question, true, normalizationBackup);
  if (contentChanged && !normalizationBackup)
    await invalidateQuizPublished(contentQuizManifestPath(repositoryPath, topic.id, quiz.id));
  return question;
}

export async function normalizeContentV2QuizQuestionAssets(
  repositoryPath: string,
  topicId: string,
  quizId: string,
): Promise<number> {
  const [topic, quiz] = await Promise.all([
    loadContentV2Topic(repositoryPath, topicId),
    loadContentV2Quiz(repositoryPath, topicId, quizId),
  ]);
  const questionsDirectory = path.join(
    contentQuizDirectory(repositoryPath, topicId, quizId),
    "questions",
  );
  let repaired = 0;
  for (const filePath of await questionFiles(questionsDirectory)) {
    const normalized = await extractContentV2InlineImageAssets(
      await readJson(filePath),
      path.join(path.dirname(questionsDirectory), "assets"),
    );
    if (!normalized.extractedCount) continue;
    await saveContentV2Question(repositoryPath, topic, quiz, normalized.value);
    repaired += 1;
  }
  return repaired;
}

export async function normalizeContentV2TopicQuestionAssets(
  repositoryPath: string,
  topicId: string,
): Promise<number> {
  let repaired = 0;
  for (const entry of topicQuizNodes(topicId)?.map(node => node.id)
    ?? await directories(path.join(contentTopicDirectory(repositoryPath, topicId), "quizzes")))
    repaired += await normalizeContentV2QuizQuestionAssets(
      repositoryPath,
      topicId,
      entry,
    );
  return repaired;
}

export async function invalidateQuizPublished(quizFilePath: string): Promise<void> {
  await markQuizPublishStateDirty(quizFilePath);
  const record = await readJson(quizFilePath).catch(() => null);
  if (!record || typeof record !== "object") return;
  const { publishedHash, publishedAt, ...fields } = record as Record<string, unknown>;
  if (publishedHash === undefined && publishedAt === undefined) return;
  await writeJson(quizFilePath, fields);
}

async function markQuizPublishStateDirty(quizFilePath: string): Promise<void> {
  const state = await readContentV2QuizPublishState(quizFilePath);
  if (!Object.keys(state.targets).length) return;
  await writeContentV2QuizPublishState(quizFilePath, {
    ...state,
    targets: Object.fromEntries(Object.entries(state.targets).map(([key, target]) => [
      key,
      { ...target, dirty: true },
    ])),
  });
}

async function markTopicPublishStateDirty(topicFilePath: string): Promise<void> {
  const state = await readContentV2TopicPublishState(topicFilePath);
  if (!Object.keys(state.targets).length) return;
  await writeContentV2TopicPublishState(topicFilePath, {
    ...state,
    targets: Object.fromEntries(Object.entries(state.targets).map(([key, target]) => [
      key,
      { ...target, dirty: true },
    ])),
  });
}

async function invalidateTopicQuizPublishStates(repositoryPath: string, topicId: string): Promise<void> {
  const quizIds = topicQuizNodes(validateId(topicId, "Topic ID"))?.map(node => node.id)
    ?? await directories(path.join(contentTopicDirectory(repositoryPath, topicId), "quizzes"));
  await Promise.all(quizIds.map((quizId) => invalidateQuizPublished(contentQuizManifestPath(repositoryPath, topicId, quizId))));
}

export async function recordContentV2Published(
  filePath: string,
  publishedHash: string,
  publishedAt: string,
): Promise<void> {
  const record = (await readJson(filePath)) as Record<string, unknown>;
  record.publishedHash = publishedHash;
  record.publishedAt = publishedAt;
  await writeJson(filePath, record);
}

export async function clearContentV2Published(filePath: string): Promise<void> {
  const record = (await readJson(filePath)) as Record<string, unknown>;
  delete record.publishedHash;
  delete record.publishedAt;
  await writeJson(filePath, record);
}

export async function readContentV2QuizPublishState(
  quizFilePath: string,
): Promise<ContentV2QuizPublishState> {
  const filePath = path.join(path.dirname(quizFilePath), "publish-state.json");
  const value = await fs
    .readFile(filePath, "utf8")
    .then((source) => JSON.parse(source) as unknown)
    .catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return null;
      throw cause;
    });
  if (value === null) return { schemaVersion: 1, targets: {} };
  if (
    !value ||
    typeof value !== "object" ||
    (value as { schemaVersion?: unknown }).schemaVersion !== 1 ||
    !(value as { targets?: unknown }).targets ||
    typeof (value as { targets?: unknown }).targets !== "object"
  )
    throw new Error("Invalid content-v2 publish-state.json.");
  return value as ContentV2QuizPublishState;
}

export async function writeContentV2QuizPublishState(
  quizFilePath: string,
  state: ContentV2QuizPublishState,
): Promise<void> {
  await writeJson(
    path.join(path.dirname(quizFilePath), "publish-state.json"),
    state,
  );
}

export async function reconcileContentV2QuizPublishState(
  quizFilePath: string,
  projectId: string,
  localHash: string,
): Promise<void> {
  const state = await readContentV2QuizPublishState(quizFilePath);
  const target = state.targets[projectId];
  if (!target?.dirty || target.contentHash !== localHash) return;
  const { dirty: _dirty, ...settledTarget } = target;
  await writeContentV2QuizPublishState(quizFilePath, {
    ...state,
    targets: {
      ...state.targets,
      [projectId]: settledTarget,
    },
  });
}

export async function readContentV2TopicPublishState(
  topicFilePath: string,
): Promise<ContentV2TopicPublishState> {
  const filePath = path.join(path.dirname(topicFilePath), "publish-state.json");
  const value = await fs.readFile(filePath, "utf8")
    .then((source) => JSON.parse(source) as unknown)
    .catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return null;
      throw cause;
    });
  if (value === null) return { schemaVersion: 1, targets: {} };
  if (!value || typeof value !== "object" ||
    (value as { schemaVersion?: unknown }).schemaVersion !== 1 ||
    !(value as { targets?: unknown }).targets ||
    typeof (value as { targets?: unknown }).targets !== "object")
    throw new Error("Invalid topic publish-state.json.");
  return value as ContentV2TopicPublishState;
}

export async function writeContentV2TopicPublishState(
  topicFilePath: string,
  state: ContentV2TopicPublishState,
): Promise<void> {
  await writeJson(path.join(path.dirname(topicFilePath), "publish-state.json"), state);
}
