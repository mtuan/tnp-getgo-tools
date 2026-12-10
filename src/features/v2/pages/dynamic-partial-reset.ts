import type { ContestQuizQuestionRecord } from "../../../shared/domain/models";
import { formatQuestionCode } from "../../quiz-editor/domain/question-dynamics";
import { resetDynamicReviewDraft } from "./dynamic-review-draft";

export type DynamicResetPart = "question" | "answer" | "explanation";
export const dynamicResetParts: DynamicResetPart[] = ["question", "answer", "explanation"];

const questionKeys = ["category", "text_en", "text_vn", "image_datas"];
const answerKeys = ["answer"];

const closing: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** Index just after a quoted string or template literal starting at `start`. */
function skipLiteral(source: string, start: number): number {
  const quote = source[start];
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") { index += 2; continue; }
    if (char === quote) return index + 1;
    if (quote === "`" && char === "$" && source[index + 1] === "{") {
      index = scanUntil(source, index + 2, "}") + 1;
      continue;
    }
    index += 1;
  }
  throw new Error("Unterminated string in dynamic code.");
}

/** Index just after a comment starting at `start`, or `start` when there is none. */
function skipComment(source: string, start: number): number {
  if (source.startsWith("//", start)) {
    const end = source.indexOf("\n", start);
    return end < 0 ? source.length : end;
  }
  if (source.startsWith("/*", start)) {
    const end = source.indexOf("*/", start + 2);
    if (end < 0) throw new Error("Unterminated comment in dynamic code.");
    return end + 2;
  }
  return start;
}

/** Index of the first stop character at nesting depth 0, skipping strings, templates and comments. */
function scanUntil(source: string, start: number, stops: string): number {
  const stack: string[] = [];
  let index = start;
  while (index < source.length) {
    const afterComment = skipComment(source, index);
    if (afterComment !== index) { index = afterComment; continue; }
    const char = source[index];
    if (char === "'" || char === "\"" || char === "`") { index = skipLiteral(source, index); continue; }
    if (!stack.length && stops.includes(char)) return index;
    if (closing[char]) stack.push(closing[char]);
    else if (char === stack.at(-1)) stack.pop();
    else if (")]}".includes(char)) throw new Error("Unbalanced brackets in dynamic code.");
    index += 1;
  }
  throw new Error("Could not read dynamic code.");
}

/** Opening brace of the object literal returned by the question generator (its last `return {` or `=> ({`). */
function returnedObjectStart(source: string): number {
  let found = -1;
  let index = 0;
  while (index < source.length) {
    const afterComment = skipComment(source, index);
    if (afterComment !== index) { index = afterComment; continue; }
    const char = source[index];
    if (char === "'" || char === "\"" || char === "`") { index = skipLiteral(source, index); continue; }
    const returnMatch = /^return\s*\{/.exec(source.slice(index, index + 64));
    const arrowMatch = /^=>\s*\(\s*\{/.exec(source.slice(index, index + 64));
    const match = returnMatch ?? arrowMatch;
    if (match && (index === 0 || !/[\w$]/.test(source[index - 1]))) found = index + match[0].length - 1;
    index += 1;
  }
  if (found < 0) throw new Error("The question code does not return an object literal.");
  return found;
}

type Property = { key: string; start: number; end: number; valueStart: number };

/** Top-level properties of the object literal whose `{` is at `open`, plus the index of its `}`. */
function readProperties(source: string, open: number): { properties: Property[]; close: number } {
  const properties: Property[] = [];
  let index = open + 1;
  for (;;) {
    while (index < source.length) {
      const afterComment = skipComment(source, index);
      if (afterComment !== index) { index = afterComment; continue; }
      if (/[\s,]/.test(source[index])) { index += 1; continue; }
      break;
    }
    if (source[index] === "}") return { properties, close: index };
    const start = index;
    const keyMatch = /^(?:([A-Za-z_$][\w$]*)|'([^']*)'|"([^"]*)")/.exec(source.slice(index));
    const end = scanUntil(source, index, ",}");
    let valueEnd = end;
    while (valueEnd > start && /\s/.test(source[valueEnd - 1])) valueEnd -= 1;
    if (keyMatch) {
      const key = keyMatch[1] ?? keyMatch[2] ?? keyMatch[3];
      const afterKey = source.slice(index + keyMatch[0].length, valueEnd);
      const colon = /^\s*:/.exec(afterKey);
      properties.push({ key, start, end: valueEnd,
        valueStart: colon ? index + keyMatch[0].length + colon[0].length : start });
    }
    index = end;
  }
}

/** Replaces the given properties of the current question generator's returned object with the starter's. */
function replaceQuestionProperties(current: string, starter: string, keys: string[]): string {
  const starterObject = readProperties(starter, returnedObjectStart(starter));
  const starterValues = new Map(starterObject.properties.map(property =>
    [property.key, starter.slice(property.valueStart, property.end).trim()]));
  const currentObject = readProperties(current, returnedObjectStart(current));
  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (const key of keys) {
    const property = currentObject.properties.find(item => item.key === key);
    const value = starterValues.get(key);
    if (property && value !== undefined) edits.push({ start: property.start, end: property.end, text: `${key}: ${value}` });
    else if (property) {
      // Remove the property together with the comma that follows it.
      const comma = /^\s*,/.exec(current.slice(property.end));
      edits.push({ start: property.start, end: property.end + (comma?.[0].length ?? 0), text: "" });
    } else if (value !== undefined) {
      // Append after the last property (and its trailing comma); formatting tidies the layout afterwards.
      const last = currentObject.properties.at(-1);
      const trailingComma = last ? /^\s*,/.exec(current.slice(last.end)) : null;
      const anchor = !last ? currentObject.close : last.end + (trailingComma?.[0].length ?? 0);
      edits.push({ start: anchor, end: anchor, text: `${last && !trailingComma ? "," : ""}\n${key}: ${value},\n` });
    }
  }
  return edits.sort((a, b) => b.start - a.start)
    .reduce((source, edit) => source.slice(0, edit.start) + edit.text + source.slice(edit.end), current);
}

/**
 * Resets only the chosen parts of the dynamic code to the starter generated from Static. Resetting every part
 * also resets the params, like the original full reset; a partial reset keeps the params and origin params.
 */
export async function resetDynamicReviewDraftParts(record: ContestQuizQuestionRecord, parts: DynamicResetPart[]) {
  const starter = await resetDynamicReviewDraft(record);
  if (dynamicResetParts.every(part => parts.includes(part)) || !record.advancedDynamic || !starter.advancedDynamic)
    return starter;
  const current = record.advancedDynamic;
  const resetQuestion = parts.includes("question");
  const resetAnswer = parts.includes("answer");
  const questionGeneratorTs = resetQuestion && resetAnswer
    ? starter.advancedDynamic.questionGeneratorTs
    : resetQuestion || resetAnswer
      ? replaceQuestionProperties(current.questionGeneratorTs, starter.advancedDynamic.questionGeneratorTs,
          resetQuestion ? questionKeys : answerKeys)
      : current.questionGeneratorTs;
  return await formatQuestionCode({
    ...starter,
    advancedDynamic: {
      ...current,
      questionGeneratorTs,
      explanationGeneratorTs: parts.includes("explanation")
        ? starter.advancedDynamic.explanationGeneratorTs
        : current.explanationGeneratorTs,
    },
  }) as ContestQuizQuestionRecord;
}
