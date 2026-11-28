import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { replaceDynamicQuestionAssetReference } from "./dynamic-question-assets.js";
import { formatQuestionCode } from "./question-dynamics.js";

type RuntimeQuestion = {
  text_en?: unknown;
  text_vn?: unknown;
  image_datas?: unknown[];
  answer?: Record<string, unknown>;
  explanation?: Record<string, unknown>;
};

type GeneratedQuestion = { question: RuntimeQuestion; params?: Record<string, unknown> };

export class DynamicInlineLogicEditError extends Error {
  constructor() {
    super("Dynamic inline edits can only change static text and existing image references.");
    this.name = "DynamicInlineLogicEditError";
  }
}

function equal(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function decodeRawText(value: string): string {
  return value.replace(/\\([\\`'"nrtbf])/g, (_match, escaped: string) => ({
    "\\": "\\", "`": "`", "'": "'", '"': '"', n: "\n", r: "\r", t: "\t", b: "\b", f: "\f",
  })[escaped] ?? escaped);
}

function escapeTemplateText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

function findClosingQuote(source: string, start: number, quote: "'" | '"'): number {
  let escaped = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) escaped = false;
    else if (character === "\\") escaped = true;
    else if (character === quote) return index;
  }
  return -1;
}

function findTemplateExpressionEnd(source: string, start: number): number {
  let depth = 1;
  let quote: "'" | '"' | "`" | null = null;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    else if (character === "}" && --depth === 0) return index;
  }
  return -1;
}

function templateParts(source: string, start: number): {
  end: number;
  raw: string[];
  expressions: string[];
} | null {
  const raw: string[] = [];
  const expressions: string[] = [];
  let segmentStart = start + 1;
  let escaped = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === "`") {
      raw.push(source.slice(segmentStart, index));
      return { end: index, raw, expressions };
    }
    if (character !== "$" || source[index + 1] !== "{") continue;
    raw.push(source.slice(segmentStart, index));
    const expressionEnd = findTemplateExpressionEnd(source, index + 2);
    if (expressionEnd < 0) return null;
    expressions.push(source.slice(index + 2, expressionEnd));
    index = expressionEnd;
    segmentStart = expressionEnd + 1;
  }
  return null;
}

function propertyLiteral(source: string, property: string): {
  start: number;
  end: number;
  quote: "'" | '"' | "`";
  raw?: string[];
  expressions?: string[];
} | null {
  const match = new RegExp(`\\b${property}\\s*:`).exec(source);
  if (!match) return null;
  const valueStart = match.index + match[0].length;
  const nextComma = source.indexOf(",", valueStart);
  const quoteStart = source.slice(valueStart, nextComma < 0 ? undefined : nextComma).search(/['"`]/);
  if (quoteStart < 0) return null;
  const start = valueStart + quoteStart;
  const quote = source[start] as "'" | '"' | "`";
  if (quote === "`") {
    const parts = templateParts(source, start);
    return parts ? { start, end: parts.end, quote, raw: parts.raw, expressions: parts.expressions } : null;
  }
  const end = findClosingQuote(source, start, quote);
  return end < 0 ? null : { start, end, quote };
}

function rewriteTemplate(raw: string[], expressions: string[], rendered: string, edited: string): string | null {
  const decoded = raw.map(decodeRawText);
  if (!rendered.startsWith(decoded[0])) return null;
  const renderedExpressions: string[] = [];
  let cursor = decoded[0].length;
  for (let index = 0; index < expressions.length; index += 1) {
    const nextRaw = decoded[index + 1];
    const next = nextRaw ? rendered.indexOf(nextRaw, cursor) : rendered.length;
    if (next < cursor) return null;
    renderedExpressions.push(rendered.slice(cursor, next));
    cursor = next + nextRaw.length;
  }
  if (cursor !== rendered.length) return null;

  const editedRaw: string[] = [];
  cursor = 0;
  for (const expressionValue of renderedExpressions) {
    if (!expressionValue) return null;
    const next = edited.indexOf(expressionValue, cursor);
    if (next < cursor) return null;
    editedRaw.push(edited.slice(cursor, next));
    cursor = next + expressionValue.length;
  }
  editedRaw.push(edited.slice(cursor));
  return `\`${editedRaw.map((part, index) => `${escapeTemplateText(part)}${expressions[index] === undefined ? "" : `\${${expressions[index]}}`}`).join("")}\``;
}

function rewritePropertyText(source: string, property: string, rendered: unknown, edited: unknown): string {
  if (equal(rendered, edited)) return source;
  if (typeof rendered !== "string" || typeof edited !== "string")
    throw new DynamicInlineLogicEditError();
  const literal = propertyLiteral(source, property);
  if (!literal) throw new DynamicInlineLogicEditError();
  const replacement = literal.quote === "`"
    ? rewriteTemplate(literal.raw ?? [], literal.expressions ?? [], rendered, edited)
    : JSON.stringify(edited);
  if (!replacement) throw new DynamicInlineLogicEditError();
  return `${source.slice(0, literal.start)}${replacement}${source.slice(literal.end + 1)}`;
}

function replaceExactStringLiteral(source: string, before: string, after: string): { source: string; replacements: number } {
  let output = "";
  let cursor = 0;
  let replacements = 0;
  while (cursor < source.length) {
    const quote = source[cursor];
    if (quote !== "'" && quote !== '"') {
      output += quote;
      cursor += 1;
      continue;
    }
    const end = findClosingQuote(source, cursor, quote);
    if (end < 0) return { source, replacements: 0 };
    const decoded = decodeRawText(source.slice(cursor + 1, end));
    if (decoded === before) {
      output += JSON.stringify(after);
      replacements += 1;
    } else output += source.slice(cursor, end + 1);
    cursor = end + 1;
  }
  return { source: output, replacements };
}

/** Rewrite only authored text literals; computed values and expressions stay dynamic. */
export async function applyDynamicInlineEdits(
  record: ContestQuizQuestionRecord,
  original: GeneratedQuestion,
  edited: ContestQuizQuestionRecord,
): Promise<ContestQuizQuestionRecord> {
  if (!record.advancedDynamic) throw new DynamicInlineLogicEditError();
  const current = original.question;
  const currentAnswer = recordValue(current.answer);
  const editedAnswer = recordValue(edited.answer);
  if (!equal(currentAnswer.correct, editedAnswer.correct)
    || !equal(currentAnswer.otherChoiceKey, editedAnswer.otherChoiceKey))
    throw new DynamicInlineLogicEditError();

  let paramsGeneratorTs = record.advancedDynamic.paramsGeneratorTs;
  let questionGeneratorTs = record.advancedDynamic.questionGeneratorTs;
  let originParamsTs = record.advancedDynamic.originParamsTs;
  let explanationGeneratorTs = record.advancedDynamic.explanationGeneratorTs;
  questionGeneratorTs = rewritePropertyText(questionGeneratorTs, "text_en", current.text_en, edited.text_en);
  questionGeneratorTs = rewritePropertyText(questionGeneratorTs, "text_vn", current.text_vn, edited.text_vn);

  const currentExplanation = recordValue(current.explanation);
  const editedExplanation = recordValue(edited.explanation);
  explanationGeneratorTs = rewritePropertyText(explanationGeneratorTs, "en", currentExplanation.en, editedExplanation.en);
  explanationGeneratorTs = rewritePropertyText(explanationGeneratorTs, "vi", currentExplanation.vi, editedExplanation.vi);

  const currentChoices = recordValue(currentAnswer.choices);
  const editedChoices = recordValue(editedAnswer.choices);
  for (const [key, value] of Object.entries(editedChoices)) {
    const before = currentChoices[key];
    if (equal(before, value)) continue;
    if (typeof before !== "string" || typeof value !== "string")
      throw new DynamicInlineLogicEditError();
    const replacements = [paramsGeneratorTs, questionGeneratorTs, originParamsTs]
      .map((field) => replaceExactStringLiteral(field, before, value));
    if (!replacements.some((replacement) => replacement.replacements))
      throw new DynamicInlineLogicEditError();
    [paramsGeneratorTs, questionGeneratorTs, originParamsTs] =
      replacements.map((replacement) => replacement.source) as [string, string, string];
  }

  const currentImages = Array.isArray(current.image_datas) ? current.image_datas : [];
  const editedImages = Array.isArray(edited.image_datas) ? edited.image_datas : [];
  if (currentImages.length !== editedImages.length) throw new DynamicInlineLogicEditError();
  let next: ContestQuizQuestionRecord = { ...record, advancedDynamic: {
    ...record.advancedDynamic,
    paramsGeneratorTs,
    questionGeneratorTs,
    originParamsTs,
    explanationGeneratorTs,
  } };
  for (let index = 0; index < currentImages.length; index += 1) {
    const currentImage = currentImages[index];
    const editedImage = editedImages[index];
    if (equal(currentImage, editedImage)) continue;
    if (typeof currentImage !== "string" || typeof editedImage !== "string")
      throw new DynamicInlineLogicEditError();
    const replaced = replaceDynamicQuestionAssetReference(next, currentImage, editedImage);
    if (!replaced.replacements) throw new DynamicInlineLogicEditError();
    next = replaced.record;
  }
  return formatQuestionCode(next) as Promise<ContestQuizQuestionRecord>;
}
