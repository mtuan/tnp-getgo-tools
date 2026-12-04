import { promises as fs } from "node:fs";
import path from "node:path";
import type { QuizQuestionRecord } from "../../../shared/domain/models.js";

const words = (value: unknown) => new Set(JSON.stringify(value ?? "").toLowerCase()
  .normalize("NFKC").match(/[\p{L}]{2,}/gu) ?? []);

/** Search only sibling quizzes; references must have reviewed dynamic code. */
export async function reviewedQuestionReferences(manifestPath: string, current: QuizQuestionRecord) {
  const currentQuiz = path.dirname(manifestPath);
  const quizzes = path.dirname(currentQuiz);
  const target = words({ en: current.text_en, vi: current.text_vn });
  const candidates: Array<{ quizId: string; questionId: string; score: number; text: unknown; answer: unknown; dynamic: unknown }> = [];
  for (const entry of await fs.readdir(quizzes, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === path.basename(currentQuiz)) continue;
    const directory = path.join(quizzes, entry.name, "questions");
    const files = await fs.readdir(directory).catch(() => []);
    for (const file of files.filter(file => file.endsWith(".json"))) {
      const record = await fs.readFile(path.join(directory, file), "utf8").then(JSON.parse).catch(() => null);
      if (!record?.dynamic?.questionGeneratorTs
        || !(record.reviewStages?.dynamic === true || !record.reviewStages && record.status === "reviewed")) continue;
      const tokens = words(record.text);
      const intersection = [...target].filter(word => tokens.has(word)).length;
      const score = intersection / Math.max(1, new Set([...target, ...tokens]).size);
      if (score < 0.1) continue;
      candidates.push({ quizId: entry.name, questionId: record.id, score,
        text: record.text, answer: record.answer,
        dynamic: Object.fromEntries(["paramsGeneratorTs", "questionGeneratorTs", "originParamsTs", "explanationGeneratorTs"]
          .map(key => [key, record.dynamic[key]])) });
    }
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, 8);
}
