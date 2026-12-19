import { promises as fs } from "node:fs";
import path from "node:path";
import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { defaultQuestionNormalization, normalizeQuestionDraft } from "../../quiz-editor/domain/normalize-question.js";
import { resolveSourceImageMarkers } from "../../quiz-editor/domain/source-image-markers.js";

type StoredQuestion = {
  order?: number;
  text?: { en?: unknown; vi?: unknown };
  assets?: unknown;
  answer?: unknown;
  explanation?: unknown;
};

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/**
 * The same rule-based Normalize the quiz page offers (no AI), run on the static
 * questions a PDF import has just written. Only the prompt, gallery, choices and
 * explanation change; status, feedback and source links stay as written.
 */
export async function normalizeImportedStaticQuestions(quizDirectory: string, questionIds: readonly string[]) {
  const assets = await fs.readdir(path.join(quizDirectory, "assets")).catch(() => [] as string[]);
  const changed: string[] = [];
  for (const id of questionIds) {
    const file = path.join(quizDirectory, "questions", `${id}.json`);
    const stored = JSON.parse(await fs.readFile(file, "utf8")) as StoredQuestion & Record<string, unknown>;
    if (!stored.text || typeof stored.text.en !== "string") continue;
    const record = {
      question_no: (stored.order ?? 0) + 1,
      text_en: stored.text.en,
      ...(typeof stored.text.vi === "string" ? { text_vn: stored.text.vi } : {}),
      ...(Array.isArray(stored.assets) ? { image_datas: stored.assets } : {}),
      answer: stored.answer,
      explanation: stored.explanation,
    } as ContestQuizQuestionRecord;
    const draft = normalizeQuestionDraft(resolveSourceImageMarkers(record, assets).draft, defaultQuestionNormalization);
    const next = {
      ...stored,
      text: { ...stored.text, en: draft.text_en, ...(typeof stored.text.vi === "string" ? { vi: draft.text_vn } : {}) },
      ...(Array.isArray(stored.assets) ? { assets: draft.image_datas } : {}),
      answer: draft.answer,
      explanation: draft.explanation,
    };
    if (same(next, stored)) continue;
    await fs.writeFile(file, `${JSON.stringify(next, null, 2)}\n`);
    changed.push(id);
  }
  return changed;
}
