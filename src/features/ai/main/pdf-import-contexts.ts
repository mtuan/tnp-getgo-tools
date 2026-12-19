import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Shared lead-ins in a PDF ("Use the following information for questions 22 to 24", a results table, a story): the
 * import returns each one once, and it is saved as a context question (`kind: "context"`) placed just before the first
 * question that uses it, with `contextRef` on every question that uses it.
 */
export interface PdfContextRow {
  key: string;
  text: string;
  textVi: string;
  elementIds: string[];
  questions: number[];
}

const string = { type: "string" };
export const pdfContextProperties = {
  key: string, text: string, textVi: string,
  elementIds: { type: "array", items: string },
  questions: { type: "array", items: { type: "integer" } },
};

export const pdfContextsInstruction = " When several questions share a lead-in printed once before them, such as"
  + " “Use the following information to answer questions 22 to 24”, a data table, a story or a set of rules, return it"
  + " once in contexts: a short lowercase key naming it (for example fifa-2018), its verbatim English and Vietnamese text"
  + " (Vietnamese empty if absent), the IDs of its text elements in reading order, and the printed numbers of every"
  + " question that uses it. Keep the lead-in sentence that names the questions. Do not repeat the shared text inside"
  + " those questions or list its element IDs on them. A sentence that belongs to only one question is not a context."
  + " Return an empty contexts array when the paper has none.";

/** A placed question: its printed number, saved ID and position in the quiz. */
export interface PlacedPdfQuestion {
  number: number;
  questionId: string;
  order: number;
}

export interface WrittenPdfContext {
  id: string;
  elementIds: string[];
  questionIds: string[];
}

const slug = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/**
 * Writes each context question into `quizDirectory/questions` and links the questions that use it. Element IDs not in
 * `knownElementIds`, or already used by a question, are dropped with a warning.
 */
export async function writePdfImportContexts(
  quizDirectory: string,
  contexts: readonly PdfContextRow[],
  placed: readonly PlacedPdfQuestion[],
  knownElementIds: ReadonlySet<string>,
  usedElementIds: ReadonlySet<string>,
): Promise<{ written: WrittenPdfContext[]; warnings: string[] }> {
  const written: WrittenPdfContext[] = [];
  const warnings: string[] = [];
  const linked = new Set<string>();
  const ids = new Set<string>();
  for (const [index, context] of contexts.entries()) {
    const users = [...new Set(context.questions)]
      .map(number => placed.find(question => question.number === number))
      .filter((question): question is PlacedPdfQuestion => Boolean(question))
      .filter(question => !linked.has(question.questionId));
    const text = context.text?.trim() ? normalizeQuestionText(context.text) : "";
    if (!text || !users.length) {
      warnings.push(`Skipped shared context ${context.key || index + 1}: ${text ? "none of its questions were imported" : "its text is empty"}.`);
      continue;
    }
    let id = `ctx-${slug(context.key) || String(index + 1)}`;
    for (let suffix = 2; ids.has(id); suffix++) id = `ctx-${slug(context.key) || String(index + 1)}-${suffix}`;
    ids.add(id);
    const elementIds = context.elementIds.filter(elementId => {
      const keep = knownElementIds.has(elementId) && !usedElementIds.has(elementId);
      if (!keep) warnings.push(`Context ${id}: skipped unknown or already assigned source element ${elementId}.`);
      return keep;
    });
    const firstOrder = Math.min(...users.map(question => question.order));
    await writeJson(path.join(quizDirectory, "questions", `${id}.json`), {
      schemaVersion: 2, id, order: firstOrder - 0.5, type: "competition-question", kind: "context", status: "draft",
      text: { en: text, ...(context.textVi?.trim() ? { vi: normalizeQuestionText(context.textVi) } : {}) },
      assets: [], answer: {},
    });
    for (const user of users.sort((left, right) => left.order - right.order)) {
      const file = path.join(quizDirectory, "questions", `${user.questionId}.json`);
      const question = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
      await writeJson(file, { ...question, contextRef: id });
      linked.add(user.questionId);
    }
    written.push({ id, elementIds, questionIds: users.map(user => user.questionId) });
  }
  return { written, warnings };
}

function writeJson(file: string, data: unknown) {
  return fs.writeFile(file, JSON.stringify(data, null, 2) + "\n");
}
