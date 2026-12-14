import { promises as fs } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { contentV2QuestionSchema } from "../domain/content-v2.js";
import type { QuizNormalizationChange, QuizNormalizationSaveResult } from "../domain/content-v3-normalization.js";
import {
  contentQuizDirectory, contentQuizManifestPath, invalidateQuizPublished,
  loadContentV2Quiz, loadContentV2Topic, saveContentV2Question,
} from "./content-v2-repository.js";
import { containsContentV2InlineImage } from "./content-v2-inline-assets.js";
import { backupQuizNormalization } from "./content-v3-normalization-backup.js";

export async function saveQuizNormalization(
  root: string, topicId: string, quizId: string, changes: unknown, backupRoot: string,
): Promise<QuizNormalizationSaveResult> {
  if (!Array.isArray(changes) || !changes.length) throw new Error("Expected question changes.");
  const [topic, quiz] = await Promise.all([loadContentV2Topic(root, topicId), loadContentV2Quiz(root, topicId, quizId)]);
  const directory = contentQuizDirectory(root, topicId, quizId);
  const manifest = contentQuizManifestPath(root, topicId, quizId);
  const inventory = new Map<string, Buffer | null>([[manifest, await fs.readFile(manifest)]]);
  const publishState = path.join(directory, "publish-state.json");
  inventory.set(publishState, await fs.readFile(publishState).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  }));
  const prepared: Array<{ change: QuizNormalizationChange; bytes: Buffer }> = [];
  for (const input of changes) {
    const before = contentV2QuestionSchema.parse(input?.before);
    const after = contentV2QuestionSchema.parse(input?.after);
    if (before.type !== "competition-question" || after.type !== before.type || after.id !== before.id
      || after.status !== "pending" || after.reviewStages?.static !== false || after.reviewStages?.dynamic !== false)
      throw new Error("Invalid quiz normalization change.");
    const file = path.join(directory, "questions", `${before.id}.json`);
    if (inventory.has(file)) throw new Error("Duplicate quiz normalization change.");
    const bytes = await fs.readFile(file);
    if (!isDeepStrictEqual(contentV2QuestionSchema.parse(JSON.parse(bytes.toString("utf8"))), before))
      throw new Error(`Question ${before.id} changed before normalization could be saved.`);
    const normalized = {
      ...before,
      text: after.text,
      assets: after.assets,
      answer: after.answer,
      explanation: after.explanation,
      dynamic: after.dynamic,
      dynamicValidation: after.dynamicValidation,
      status: after.status,
      reviewStages: after.reviewStages,
    };
    if (containsContentV2InlineImage(normalized))
      throw new Error("Quiz normalization cannot change a question with embedded image data.");
    inventory.set(file, bytes);
    prepared.push({ change: { before, after: normalized }, bytes });
  }
  const backupPath = await backupQuizNormalization(backupRoot, directory, inventory);
  console.info("[GetGo Tools] Verified quiz normalization backup", backupPath, [...inventory.keys()]);
  // Invalidate early so even an interrupted batch cannot leave a changed quiz marked as published.
  await invalidateQuizPublished(manifest);
  const result: QuizNormalizationSaveResult = { saved: [], failed: [], backupPath };
  for (const { change, bytes } of prepared) {
    try {
      result.saved.push(await saveContentV2Question(root, topic, quiz, change.after, bytes));
    } catch (error) {
      console.error("[GetGo Tools] Failed to save normalized question", change.after.id, error);
      result.failed.push(change.after.id);
    }
  }
  return result;
}
