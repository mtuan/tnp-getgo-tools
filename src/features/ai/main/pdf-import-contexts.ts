import { normalizeQuestionText } from "@tnp/getgo-logics/quiz-builder";
import { plainMathSymbols } from "../../../shared/domain/styled-math-symbols.js";
import { restorePdfQuotes } from "../../../shared/domain/pdf-quotes.js";
import { promises as fs } from "node:fs";
import path from "node:path";
import { orderBefore, withoutSourceMarkers } from "../../topics/domain/shared-context.js";
import type { CliAiProvider } from "./cli-ai-provider.js";
import { showContextsAsPrinted, type SourceMapping } from "./quiz-context-crops.js";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js";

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
  /** The exam it is printed in, like a question's, when the PDF collects several. */
  exam?: number;
  /** The number of the first question printed after the context. Missing in imports saved before it was asked for. */
  printedBefore?: number;
}

const string = { type: "string" };
export const pdfContextProperties = {
  key: string, text: string, textVi: string,
  elementIds: { type: "array", items: string },
  questions: { type: "array", items: { type: "integer" } },
  printedBefore: { type: "integer" }, exam: { type: "integer" },
};

export const pdfContextsInstruction = " When several questions share a lead-in printed once before them, such as"
  + " “Use the following information to answer questions 22 to 24”, a data table, a story or a set of rules, return it"
  + " once in contexts: a short lowercase key naming it (for example fifa-2018), its verbatim English and Vietnamese text"
  + " (Vietnamese empty if absent), the IDs of its text elements in reading order, and the printed numbers of every"
  + " question that uses it, and in printedBefore the number of the first question printed after it, whether or not that"
  + " question uses it. Set exam as for questions: a context and the questions that use it are in the same exam. Keep the lead-in sentence that names the questions. Do not repeat the shared text inside"
  + " those questions or list its element IDs on them. A sentence that belongs to only one question is not a context."
  + " Return an empty contexts array when the paper has none.";

/** A placed question: its printed number, saved ID and position in the quiz. */
export interface PlacedPdfQuestion {
  number: number;
  questionId: string;
  order: number;
  /** The exam it belongs to (1-based) when the PDF collects several, which may repeat numbers. */
  exam?: number;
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
  const orders = new Set<number>();
  for (const [index, context] of contexts.entries()) {
    // Several exams in one PDF repeat their numbers, so a number means the question of the context's own exam.
    const find = (number: number | undefined) => placed.find(question => question.number === number && question.exam && question.exam === context.exam)
      ?? placed.find(question => question.number === number);
    const users = [...new Set(context.questions)]
      .map(find)
      .filter((question): question is PlacedPdfQuestion => Boolean(question))
      .filter(question => !linked.has(question.questionId));
    const text = context.text?.trim() ? normalizeQuestionText(restorePdfQuotes(plainMathSymbols(withoutSourceMarkers(context.text)))) : "";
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
    // Where the paper prints it, and never after a question that uses it.
    const firstOrder = Math.min(...users.map(question => question.order),
      find(context.printedBefore)?.order ?? Infinity);
    const order = orderBefore(firstOrder, orders);
    orders.add(order);
    const next = find(context.printedBefore);
    if (next && !users.includes(next) && !linked.has(next.questionId))
      warnings.push(`${next.questionId} is printed right after context ${id} but does not use it. Check it.`);
    await writeJson(path.join(quizDirectory, "questions", `${id}.json`), {
      schemaVersion: 2, id, order, type: "competition-question", kind: "context", status: "draft",
      text: { en: text, ...(context.textVi?.trim() ? { vi: normalizeQuestionText(restorePdfQuotes(plainMathSymbols(withoutSourceMarkers(context.textVi)))) } : {}) },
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

/**
 * Replaces the text of the imported contexts by the context as printed (see quiz-context-crops.ts) and saves them.
 * A picture that the crop already shows leaves its question, and its elements leave the question's `mapping` entry.
 */
export async function printImportedContexts({ root, directory, pdf, mapping, contextIds, questionIds, generate }: {
  root: string;
  directory: string;
  pdf: string;
  mapping: SourceMapping[];
  contextIds: readonly string[];
  questionIds: readonly string[];
  generate: CliAiProvider["generate"];
}): Promise<string[]> {
  type Stored = Parameters<typeof showContextsAsPrinted>[0]["questions"][number];
  const fileOf = (id: string) => path.join(directory, "questions", `${id}.json`);
  const load = (ids: readonly string[]) => Promise.all(ids.map(async id => JSON.parse(await fs.readFile(fileOf(id), "utf8")) as Stored));
  const [contexts, questions] = await Promise.all([load(contextIds), load(questionIds)]);
  const printed = await showContextsAsPrinted({ root, directory, pdf, mapping, contexts, questions, generate });
  const { pages } = JSON.parse(await fs.readFile(path.join(directory, "source-extract", "document.json"), "utf8")) as {
    pages: Array<{ elements: Array<{ id: string; asset?: string | null }> }>;
  };
  const pictures = new Map(pages.flatMap(page => page.elements.flatMap(element => element.asset ? [[element.id, path.basename(element.asset)] as const] : [])));
  for (const question of questions) {
    const next = printed.questions.get(question.id);
    const entry = mapping.find(item => item.questionId === question.id);
    if (!next || !entry) continue;
    const names = new Set(question.assets.filter(asset => !next.assets.includes(asset)).map(asset => path.basename(imageAssetPath(asset) ?? "")));
    entry.elementIds = entry.elementIds.filter(id => !names.has(pictures.get(id) ?? ""));
  }
  for (const [id, saved] of [...printed.contexts, ...printed.questions]) await writeJson(fileOf(id), saved);
  return printed.notes;
}

function writeJson(file: string, data: unknown) {
  return fs.writeFile(file, JSON.stringify(data, null, 2) + "\n");
}
