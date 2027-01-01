import { checkAnswer, questionLabelledAnswers, type LabelledAnswer } from "@tnp/getgo-logics/domain";
import { answerRuntime, readWrittenAnswer, storedWrittenAnswer, type AnswerQuestion } from "./answer-writing.js";

type AnswerRecord = Record<string, unknown>;
export type AnswerProblem = "missing" | "empty" | "unreadable" | "labels" | "list" | "alternatives" | "unit" | "notNumber" | "sentence";
export interface AnswerLanguageResult {
  problem: AnswerProblem;
  reason: string;
  /** The same answer in a valid form. Missing when a person has to decide. */
  fixed?: AnswerRecord;
  /** The student gets exactly the same inputs and marking; only the stored form is different. */
  sameForStudent?: boolean;
}

/** "a), c)" names parts of the question, it does not give their values. */
const NAMES_PART = /^\(?[a-h1-9]\)$/iu;
const OR = /\s(?:or|hoặc)\s/iu;
const LIST_BREAK = /^(?:\s*[;\n]\s*|\s*,\s+|\s+(?:and|và)\s+)/iu;
/** "1,2,3" is a list, while "1,234,567" is one number and "1,57" a decimal. */
const TIGHT_LIST = /^-?\d+(?:,-?\d+){2,}$/;
const GROUPED_NUMBER = /^-?\d{1,3}(?:,\d{3})+$/;
/** The start of a part: "a)", "(a)", "a." or "1)". */
const PART_START = /(?:^|[\s,;]+)\(?([a-h]|[1-9])\s*[).:](?=\s+\S)/giu;
/** Words that do work in a sentence; a name or a colour has none of them. */
const MANY_WORDS = 5;
const MATHS_STATEMENT = /[△∠⊥⟂∥≅∽]|\/\/|(?:^|[^\\])\\(?:triangle|angle|perp|parallel)\b/u;

/** A date such as "Thursday, May 14" has a comma but is one value. */
const DATE_TEXT = /^(?:mon|tues|wednes|thurs|fri|satur|sun)day,\s+\p{L}+\s+\d{1,2}(?:st|nd|rd|th)?$/iu;

/** The values between separators that stand in no brackets: "(−1; 1), (0; 0)" is two points. */
function splitValues(text: string): string[] {
  if (DATE_TEXT.test(text)) return [text];
  if (TIGHT_LIST.test(text) && !GROUPED_NUMBER.test(text)) return text.split(",");
  const values: string[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < text.length; index++) {
    if ("([{".includes(text[index]!)) depth += 1;
    else if (")]}".includes(text[index]!)) depth = Math.max(0, depth - 1);
    const separator = depth ? undefined : LIST_BREAK.exec(text.slice(index))?.[0];
    if (!separator) continue;
    values.push(text.slice(from, index));
    from = index + separator.length;
    index = from - 1;
  }
  return [...values, text.slice(from)].map(value => value.trim()).filter(Boolean);
}
/** Only words count, so a calculation such as "1 + 3 + 5 = 9" is no sentence. */
const isLong = (text: string) => (text.length > 1 && MATHS_STATEMENT.test(text)) || (text.match(/(?<![\p{L}\\])\p{L}{2,}/gu) ?? []).length > MANY_WORDS;
const simple = (value: string) => value.replace(/\$/g, "").trim();

function listAdvice(parts: string[]): string {
  const named = parts.map(part => /^([\p{L}\p{N} ]{1,30}):\s*(\S.*)$/u.exec(part));
  return named.every(match => match) ? `Write ${named.map(match => `"${match![1]}": ${match![2]}`).join(", ")} for one box each.`
    : `Write (${parts.join(", ")}) for any order, [${parts.join(", ")}] for this order, or give each one a label.`;
}

/** Why one value of an answer is not one value, or undefined when it is. */
function valueProblem(value: string): Pick<AnswerLanguageResult, "problem" | "reason"> | undefined {
  if (!value.trim()) return { problem: "empty", reason: "The answer is empty." };
  const parts = splitValues(value);
  if (OR.test(value)) return { problem: "alternatives", reason: `"${value}" can mean that any one value is right, or that all of them are needed.` };
  if (parts.length > 1) return parts.some(isLong)
    ? { problem: "sentence", reason: `"${value}" is a sentence or several statements, which a student cannot type exactly.` }
    : { problem: "list", reason: `"${value}" is ${parts.length} values in one box. ${listAdvice(parts)}` };
  return isLong(value) ? { problem: "sentence", reason: `"${value}" is a sentence, which a student cannot type exactly.` } : undefined;
}

/** "a) xx (a); b) yy (b)", also with "1)" and with "and" between the parts. The labels must run in order from the first. */
function partsOf(text: string): LabelledAnswer[] | undefined {
  const marks = [...text.matchAll(PART_START)];
  if (marks.length < 2 || marks[0]!.index !== 0) return undefined;
  const parts = marks.map((mark, index) => {
    const label = mark[1]!;
    const value = text.slice(mark.index + mark[0].length, marks[index + 1]?.index).trim()
      .replace(/[\s,;]+$/u, "").replace(/\s+(?:and|và)$/iu, "").replace(new RegExp(`\\s*\\(${label}\\)$`, "iu"), "").trim();
    return { label, value };
  });
  const first = parts[0]!.label;
  return /^[aA1]$/.test(first) && parts.every(({ label, value }, index) => value && label === String.fromCharCode(first.charCodeAt(0) + index)) ? parts : undefined;
}

/** How many parts, a) b) or 1) 2), the question itself asks for. */
function askedLabels(text: unknown): string[] {
  const found = [...new Set([...(typeof text === "string" ? text : "").matchAll(/(?<![\p{L}\p{N}])([a-h]|[1-9])\)/gu)].map(match => match[1]!))];
  return found.length > 1 && found.every((label, index) => label === String.fromCharCode(found[0]!.charCodeAt(0) + index)) && /^[a1]$/.test(found[0]!) ? found : [];
}

const studentView = (question: AnswerQuestion, answer: AnswerRecord) => JSON.stringify(answerRuntime(question, answer));

/** One box per part. Older forms such as "a) 7; b) 45" already show these boxes, and then nothing changes for a student. */
function labelledResult(question: AnswerQuestion, parts: LabelledAnswer[], reason: string): AnswerLanguageResult {
  const wrong = parts.flatMap(({ label, value }) => {
    const found = valueProblem(value);
    return found ? [{ ...found, reason: `Part ${label}: ${found.reason}` }] : [];
  });
  if (wrong.length) return { problem: wrong[0]!.problem, reason: wrong.map(item => item.reason).join(" ") };
  const { inputType: _inputType, ...kept } = question.answer;
  // "1)" and "2)" have no short form, so their labels are kept as written.
  const fixed: AnswerRecord = /^\d/.test(parts[0]!.label)
    ? { ...kept, type: "multiple_input", correct: parts.map(({ value }) => value),
      inputs: parts.map(({ label, value }) => ({ correct: value, inputType: /^-?\d+(?:\.\d+)?$/.test(value) ? "number" : "text", label_en: `${label})` })) }
    : { ...kept, type: "input", correct: Object.fromEntries(parts.map(({ label, value }) => [label, value])) };
  return { problem: "labels", reason, fixed, sameForStudent: studentView(question, fixed) === studentView(question, question.answer) };
}

function checkText(question: AnswerQuestion, text: string): AnswerLanguageResult | undefined {
  const { answer } = question;
  const labelled = questionLabelledAnswers(question as Parameters<typeof questionLabelledAnswers>[0]);
  // "x = 6, y = 5" and "cột: 3, hàng: 1" are stored as written, one input for each.
  if (labelled && labelled[0]!.label.length > 1) return undefined;
  const parts = partsOf(text);
  if (labelled && JSON.stringify(labelled) === JSON.stringify(parts ?? labelled)) return labelledResult(question, labelled, "The parts are in one text instead of one value for each label.");
  if (parts) return labelledResult(question, parts, "The parts are in one text, so the student gets one box for all of them.");
  const values = splitValues(text);
  const asked = [question.text_en, question.text_vn].map(askedLabels).find(labels => labels.length) ?? [];
  if (!OR.test(text) && values.length > 1 && values.length === asked.length && !values.some(value => valueProblem(value) || NAMES_PART.test(value)))
    return labelledResult(question, values.map((value, index) => ({ label: asked[index]!, value })), "The question asks for parts, and their values are in one text.");
  const wrong = valueProblem(text);
  if (wrong) return wrong;
  if (answer.inputType === "number" && !Number.isFinite(Number(simple(text)))) return { problem: "notNumber", reason: `"${text}" stands in a number box, which cannot take it.` };
  if (answer.inputType) return undefined;
  // "450 km" is a number with its unit beside the box.
  const { node } = readWrittenAnswer(text);
  if (node?.kind !== "value" || !node.unit) return undefined;
  const fixed = storedWrittenAnswer(node, answer);
  return { problem: "unit", reason: `The unit of "${text}" belongs beside the box.`, fixed };
}

/** What is wrong with a saved answer in the answer language, or undefined when it is valid. */
export function checkAnswerLanguage(question: AnswerQuestion): AnswerLanguageResult | undefined {
  const { answer } = question;
  const type = String(answer?.type ?? "");
  if (!answer || !type) return { problem: "missing", reason: "The question has no answer." };
  if (Object.keys(answer.choices ?? {}).length || answer.verify || answer.options || type === "image" || type.endsWith("_choice")) return undefined;
  const { correct } = answer;
  if (type === "multiple_input" || Array.isArray(correct)) {
    const inputs = Array.isArray(answer.inputs) ? answer.inputs as AnswerRecord[] : undefined;
    const values = (inputs ? inputs.flatMap(part => part.accepted || part.verify || part.options ? [] : part.correct) : correct as unknown[]) ?? [];
    if (!values.length && !inputs?.length) return { problem: "empty", reason: "The answer is empty." };
    const wrong = values.flatMap(value => typeof value === "object" ? [] : valueProblem(String(value ?? "")) ?? []);
    return wrong.length ? { problem: wrong[0]!.problem, reason: wrong.map(item => item.reason).join(" ") } : undefined;
  }
  if (correct && typeof correct === "object") {
    const wrong = Object.entries(correct).flatMap(([label, value]) => {
      const found = valueProblem(String(value ?? ""));
      return found ? [{ ...found, reason: `Part ${label}: ${found.reason}` }] : [];
    });
    return wrong.length ? { problem: wrong[0]!.problem, reason: wrong.map(item => item.reason).join(" ") } : undefined;
  }
  const text = String(correct ?? "").trim();
  if (!text) return { problem: "empty", reason: "The answer is empty." };
  if (answer.accepted || ["time", "date", "dropdown"].includes(String(answer.inputType))) return undefined;
  return checkText(question, text);
}

/** Whether the written values, one for each input, are marked right for this answer, and a wrong first one is not. */
export function marksValuesRight(question: AnswerQuestion, answer: AnswerRecord, values: string[]): boolean {
  const runtime = answerRuntime(question, answer) as Parameters<typeof checkAnswer>[0];
  const typed = (items: string[]) => runtime.inputParts?.length ? JSON.stringify(items) : items[0];
  return checkAnswer(runtime, typed(values)).correct && !checkAnswer(runtime, typed(["no such value", ...values.slice(1)])).correct;
}
