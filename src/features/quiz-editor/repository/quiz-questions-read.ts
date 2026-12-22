import { promises as fs } from "node:fs";
import path from "node:path";
import { contentV2QuestionSchema } from "../../topics/domain/content-v2.js";
import type { SavedQuizQuestion } from "../domain/saved-quiz-question.js";
import { defaultQuestions, normalizeQuestion, questionNumber } from "./quiz-questions.js";

/**
 * A quiz's saved questions (its questions/qNN.json), only read: unlike loadQuizQuestions it never moves a legacy
 * quiz to question files or marks its manifest, so a preview changes nothing. A quiz not moved yet is read from its
 * original quiz.ts or JSON.
 */
export async function readSavedQuizQuestions(manifestPath: string): Promise<SavedQuizQuestion[]> {
  const directory = path.join(path.dirname(manifestPath), "questions");
  const files = (await fs.readdir(directory).catch(() => [] as string[])).filter(name => /^q\d+\.json$/i.test(name))
    .sort((left, right) => questionNumber(left) - questionNumber(right));
  if (!files.length) return (await defaultQuestions(path.dirname(manifestPath))).map(record => ({ record }));
  return Promise.all(files.map(async (file): Promise<SavedQuizQuestion> => {
    const raw = JSON.parse(await fs.readFile(path.join(directory, file), "utf8")) as Record<string, unknown>;
    const parsed = raw.schemaVersion === 2 ? contentV2QuestionSchema.safeParse(raw) : null;
    return parsed?.success ? { question: parsed.data } : { record: normalizeQuestion(raw, Math.max(0, questionNumber(file) - 1)) };
  }));
}
