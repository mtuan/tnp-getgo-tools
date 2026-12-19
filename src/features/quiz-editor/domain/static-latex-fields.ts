import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { isContextQuestion } from "../../topics/domain/shared-context.js";

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function staticLatexFields(question: ContestQuizQuestionRecord) {
  const fields = new Map<string, { text: string; set: (text: string) => void }>();
  function add(id: string, text: unknown, set: (text: string) => void) {
    if (typeof text === "string" && text.trim() && !text.trim().startsWith("asset:"))
      fields.set(id, { text, set });
  }
  for (const key of ["text_en", "text_vn"] as const) {
    const text = question[key];
    if (Array.isArray(text)) {
      text.forEach((line, index) => add(`${key}.${index}`, line, value => { text[index] = value; }));
    } else {
      add(key, text, value => { question[key] = value; });
    }
  }
  if (!isContextQuestion(question)) {
    const explanation = asObject(question.explanation);
    for (const locale of ["en", "vi"]) {
      add(`explanation.${locale}`, explanation[locale], value => { explanation[locale] = value; });
    }
    const choices = asObject(asObject(question.answer).choices);
    for (const [key, text] of Object.entries(choices)) {
      add(`choices.${key}`, text, value => { choices[key] = value; });
    }
  }
  return fields;
}

export function applyStaticLatexEdits(
  question: ContestQuizQuestionRecord,
  edits: NonNullable<StaticQuestionAnswerResult["latexRevision"]>,
): ContestQuizQuestionRecord {
  if (!edits.length) return question;
  const draft = structuredClone(question);
  const fields = staticLatexFields(draft);
  for (const { id, text } of edits) {
    const field = fields.get(id);
    if (!field) throw new Error(`LaTeX draft contains an invalid field: ${id}`);
    field.set(text);
  }
  return draft;
}
