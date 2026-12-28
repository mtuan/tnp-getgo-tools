import type { ContestQuizQuestionRecord, DynamicQuestionAiJob, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js";
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js";
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import { contentQuizManifestPath, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js";
import { groupedContentV3TopicId, withGroupedContentV3 } from "../../topics/repository/content-source.js";
import { questionRecord } from "./answer-verification-jobs.js";
import { withQuizWriteLock } from "./quiz-write-lock.js";

type QuizTarget = { topicId: string; quizId: string };
type DraftReason = NonNullable<DynamicQuestionAiJob["draftReason"]>;
export type ReextractedImagesOutcome = { status: "saved" | "unchanged" } | { status: "draft"; reason: DraftReason };

/** The question with only its images (body, inline and options) taken from the applied result. */
export function withAppliedImages(question: CompetitionQuestionV2, applied: ContestQuizQuestionRecord): CompetitionQuestionV2 {
  return {
    ...question,
    text: { ...question.text, en: applied.text_en as CompetitionQuestionV2["text"]["en"],
      ...(applied.text_vn === undefined ? {} : { vi: applied.text_vn as CompetitionQuestionV2["text"]["en"] }) },
    assets: applied.image_datas as CompetitionQuestionV2["assets"],
    answer: applied.answer as CompetitionQuestionV2["answer"],
  };
}

/**
 * Saves new images into a question that still is what the AI worked on, else returns false. Static has to be reviewed
 * again and Dynamic keeps its state. The save also adds the old images to the question's change history, for undo.
 */
export function saveAppliedImages(root: string, target: QuizTarget, questionId: string, applied: ContestQuizQuestionRecord,
  isCurrent: (latest: CompetitionQuestionV2) => boolean): Promise<boolean> {
  return withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId);
    if (latest.type !== "competition-question" || !isCurrent(latest)) return false;
    const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)]);
    await saveContentV2Question(root, topic, quiz, {
      ...withAppliedImages(latest, applied),
      status: latest.status === "reviewed" ? "pending" : latest.status,
      reviewStages: { static: false, dynamic: latest.reviewStages?.dynamic ?? latest.status === "reviewed" },
    } as CompetitionQuestionV2);
    return true;
  }));
}

const staticFields = ["category", "text_en", "text_vn", "image_datas", "answer", "explanation"] as const;
const imageFields = ["text_en", "text_vn", "image_datas", "answer"] as const;
const usedImages = (record: ContestQuizQuestionRecord) => new Set([...JSON.stringify(imageFields.map(field => record[field]))
  .matchAll(/asset:[^\s"'`\\)\]}]+/g)].map(match => imageAssetPath(match[0])));

/** True when the result also fills in option text read from the PDF, which a person checks before it is saved. */
export const fillsOptionText = (result: StaticQuestionAnswerResult) => Object.values(result.imageRevision?.choices ?? {})
  .some(value => !value.startsWith("asset:") && !inlineImageAssetReferences(value).length);

/** Why a result can't be saved by itself; undefined when it can. */
export function reextractedImagesProblem(submitted: ContestQuizQuestionRecord, applied: ContestQuizQuestionRecord,
  result: StaticQuestionAnswerResult): DraftReason | undefined {
  // Some images were left for a person to place.
  if (result.availableImages?.length) return "unplaced-images";
  if (fillsOptionText(result)) return "option-text";
  // Pictures were taken away, but none was extracted in their place.
  const before = usedImages(submitted);
  const after = usedImages(applied);
  return [...after].every(image => before.has(image)) && after.size < before.size ? "images-removed" : undefined;
}

/** Puts the result of an image extraction command into the saved question, or says why it has to stay a draft. */
export async function saveReextractedImages(root: string, input: { route: string; manifestPath?: string; question: ContestQuizQuestionRecord },
  result: StaticQuestionAnswerResult): Promise<ReextractedImagesOutcome> {
  const submitted = input.question;
  const applied = applyAiAnswer(structuredClone(submitted), result);
  if (imageFields.every(field => contentValuesEqual(submitted[field], applied[field]))) return { status: "unchanged" };
  const problem = reextractedImagesProblem(submitted, applied, result);
  if (problem) return { status: "draft", reason: problem };
  const match = /^\/v2\/topics\/content-v3\/(.+)\/quizzes\/([^/]+)\/([^/]+)$/.exec(input.route);
  if (!match) return { status: "draft", reason: "save-failed" };
  const [topicLocator, quizId, questionId] = match.slice(1).map(decodeURIComponent);
  const topicId = await withGroupedContentV3(root, async () => {
    const id = groupedContentV3TopicId(topicLocator);
    if (!id || contentQuizManifestPath(root, id, quizId) !== input.manifestPath) throw new Error("The quiz path does not match its route.");
    return id;
  });
  // Unsaved edits, or a save since the job started: a person decides, so nothing is overwritten.
  const saved = await saveAppliedImages(root, { topicId, quizId }, questionId, applied, latest => {
    const stored = questionRecord(latest) as ContestQuizQuestionRecord;
    return staticFields.every(field => contentValuesEqual(stored[field], submitted[field]));
  });
  return saved ? { status: "saved" } : { status: "draft", reason: "question-edited" };
}
