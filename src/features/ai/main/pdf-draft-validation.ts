import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV2QuestionSchema, contentV2QuizSchema } from "../../topics/domain/content-v2.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";

function assetReferences(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith("asset:") ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(assetReferences);
  if (value && typeof value === "object") return Object.values(value).flatMap(assetReferences);
  return [];
}

export async function validatePdfDraftQuiz(directory: string, questionIds: string[]) {
  const issues: string[] = [];
  let loadedQuestions = 0;
  try { contentV2QuizSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "quiz.json"), "utf8"))); }
  catch (error) { issues.push(`quiz.json: ${error instanceof Error ? error.message : String(error)}`); }
  for (const id of questionIds) {
    try {
      const question = contentV2QuestionSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "questions", `${id}.json`), "utf8")));
      loadedQuestions += 1;
      for (const reference of assetReferences(question)) {
        const asset = imageAssetPath(reference);
        if (!asset || asset !== path.basename(asset)) issues.push(`${id}: invalid asset reference ${reference}.`);
        else await fs.access(path.join(directory, "assets", asset)).catch(() => issues.push(`${id}: missing asset ${asset}.`));
      }
    } catch (error) { issues.push(`${id}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return { issues, loadedQuestions };
}
