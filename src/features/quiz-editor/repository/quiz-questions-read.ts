import { promises as fs } from "node:fs";
import path from "node:path";
import type { QuizQuestionRecord } from "../../../shared/domain/models.js";
import { defaultQuestions, normalizeQuestion, questionNumber } from "./quiz-questions.js";

/**
 * A quiz's saved questions (its questions/qNN.json), only read: unlike loadQuizQuestions it never moves a legacy
 * quiz to question files or marks its manifest, so a preview changes nothing. A quiz not moved yet is read from its
 * original quiz.ts or JSON.
 */
export async function readSavedQuizQuestions(manifestPath: string): Promise<QuizQuestionRecord[]> {
  const directory = path.join(path.dirname(manifestPath), "questions");
  const files = (await fs.readdir(directory).catch(() => [] as string[])).filter(name => /^q\d+\.json$/i.test(name));
  if (!files.length) return defaultQuestions(path.dirname(manifestPath));
  const records = await Promise.all(files.map(async file => normalizeQuestion(
    JSON.parse(await fs.readFile(path.join(directory, file), "utf8")) as Record<string, unknown>, Math.max(0, questionNumber(file) - 1))));
  return records.sort((left, right) => Number(left.question_no) - Number(right.question_no));
}
