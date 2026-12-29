import type { ContestQuizQuestionRecord, StaticQuestionAnswerResult } from "../../../shared/domain/models.js";
import { isContextQuestion } from "../../topics/domain/shared-context.js";

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const isImageChoice = (value: unknown) => typeof value === "string" && /^\s*(?:asset:|data:image\/)/.test(value);

/** A choice question with no picture-only choice left is a text choice; every other answer keeps its type. */
export function withChoiceType<T extends Record<string, unknown>>(answer: T): T {
  const choices = Object.values(asObject(answer.choices));
  return answer.type === "image_choice" && choices.length && !choices.some(isImageChoice) ? { ...answer, type: "text_choice" } : answer;
}

export function staticLatexFields(question: ContestQuizQuestionRecord) {
  const fields = new Map<string, { text: string; set: (text: string) => void }>();
  function add(id: string, text: unknown, set: (text: string) => void, picture = false) {
    if (typeof text === "string" && text.trim() && (picture || !text.trim().startsWith("asset:")))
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
      add(`choices.${key}`, text, value => { choices[key] = value; }, true);
    }
    const vietnamese = asObject(asObject(question.answer).choices_vn);
    for (const [key, text] of Object.entries(vietnamese)) {
      add(`choices_vn.${key}`, text, value => { vietnamese[key] = value; });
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
  if (draft.answer && typeof draft.answer === "object" && !Array.isArray(draft.answer))
    draft.answer = withChoiceType(asObject(draft.answer));
  return draft;
}
