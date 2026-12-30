import { acceptedAnswers, answerLabelText, answerText, answerValueText, formatAnswerNotation, groupedAnswers, type AnswerNode, type AnswerNotationProblem, hasTimePeriod, isItemAnswer, isTimeAnswer, normalizedTimeAnswer, timeAnswerText, labelledAnswers, orderAnswer, pickAnswer, plainOrderItemText, questionLabelledAnswers, resolveQuizAnswerInputType, type IQuizInputOption, type QuizInputType, type QuizTimeFormat } from "@tnp/getgo-logics/domain";
import { hideMoneyDollars } from "../../../shared/domain/money-dollars.js";
import { groupFromText, isWritable, readWrittenAnswer, storedWrittenAnswer, writtenAnswer, type AnswerQuestion } from "./answer-writing.js";

type AnswerRecord = Record<string, unknown>;
/** `written`: the whole answer in the answer notation, which decides the inputs. */
export type InputAnswerMode = "written" | "single" | "list" | "inputs" | "order" | "image";
export interface InputOptionDraft { value?: string; textEn: string; textVn: string }

/** One item to pick. The used ones are right; when the order counts, from top to bottom. */
export interface OrderItemDraft extends InputOptionDraft { used: boolean }

/** One input as the answer editor shows it. */
export interface InputDraft {
  labelEn: string;
  labelVn: string;
  unit: string;
  unitVn: string;
  inputType: QuizInputType;
  /** Any one of several right values is written "7 or 11". For several values in one input, a list: `(1, 5, 7)` in any order, `[1, 5, 7]` in this order. */
  correct: string;
  options: InputOptionDraft[];
  /** The other right values of a picked time or date, which count while the picked one stays as it was. */
  accepted?: string[];
  /** How a time is picked. */
  timeFormat: QuizTimeFormat;
  /** The right option of a dropdown. */
  correctOption: number;
  /** The stored part, for its question text and other settings. */
  source?: AnswerRecord;
}

export interface InputAnswerDraft {
  mode: InputAnswerMode;
  /** The answer in the notation, with its unit. */
  written: string;
  unit: string;
  unitVn: string;
  /** The question's own line above the answer. */
  promptEn: string;
  promptVn: string;
  inputs: InputDraft[];
  values: string[];
  valueType: "text" | "number";
  orderRequired: boolean;
  separator: string;
  items: OrderItemDraft[];
  /** The question's text, whose formulas become the items when a typed answer changes to pick in order. */
  questionText: string;
  /** The picture of an image answer. */
  image: string;
}

export type InputAnswerProblem = "correct" | "number" | "time" | "listValues" | "options" | "duplicateOptions" | "values" | "listNumber" | "listType" | "duplicateValues"
  | "orderItems" | "orderUsed" | "orderDuplicates";

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const MARKUP = /[\\`*_$~!<>[\]#|]/;
const text = (value: unknown) => typeof value === "string" ? value : "";
const editedKeys = new Set(["type", "correct", "inputType", "label_en", "label_vn", "unit", "unit_vn", "options", "timeFormat", "accepted"]);
/** Settings that only a list of values has. */
const listKeys = ["orderRequired", "separator", "verify"];
const inputKeys = new Set([...editedKeys, ...listKeys]);
const omit = (record: AnswerRecord, keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));

export const emptyInput = (): InputDraft => ({
  labelEn: "", labelVn: "", unit: "", unitVn: "", inputType: "number", correct: "", timeFormat: "24h", options: [], correctOption: 0,
});

export const emptyOrderItem = (used = true): OrderItemDraft => ({ textEn: "", textVn: "", used });

/** The list written in one input, in the answer notation; undefined for a single value. */
function writtenList(correct: string): { values: string[]; ordered: boolean; problem?: AnswerNotationProblem } | undefined {
  const text = correct.trim();
  if (!/^[([]/.test(text)) return undefined;
  const { node, problem } = readWrittenAnswer(text);
  // Text such as "[1, 5)" only starts like a list.
  if (problem) return problem === "unclosed" ? undefined : { values: [], ordered: text.startsWith("["), problem };
  if (node.kind !== "set" && node.kind !== "array") return undefined;
  const values = node.items.flatMap(item => item.kind === "value" ? [answerValueText(item)] : []);
  return values.length === node.items.length ? { values, ordered: node.kind === "array" } : { values: [], ordered: false, problem: "tooDeep" };
}

/** The values written as `(1, 5, 7)` or `[1, 5, 7]`; a value in quotes may hold a comma. Undefined when the input takes one value. */
export function inputValues(input: Pick<InputDraft, "correct" | "inputType">): string[] | undefined {
  return input.inputType === "text" || input.inputType === "number" ? writtenList(input.correct)?.values : undefined;
}

const listText = (values: string[], ordered: boolean) => formatAnswerNotation({ kind: ordered ? "array" : "set",
  items: values.map((value): AnswerNode => ({ kind: "value", inputType: NUMBER.test(value) && !value.startsWith("+") ? "number" : "text", value })) });
/** The right values written as "7 or 11"; undefined for one value. */
function writtenAccepted(input: Pick<InputDraft, "correct" | "inputType">): string[] | undefined {
  if (input.inputType !== "text" && input.inputType !== "number") return undefined;
  const { node } = readWrittenAnswer(input.correct);
  return node?.kind === "value" ? node.accepted : undefined;
}
/** Stored text that looks like a list, "(3, 4)", or holds "or", is shown in quotes, so it stays one text. */
const literalText = (value: string) => value.startsWith('"') || writtenList(value) || writtenAccepted({ correct: value, inputType: "text" }) ? `"${value.replace(/["\\]/g, "\\$&")}"` : value;
function plainText(correct: string): string {
  if (!correct.startsWith('"')) return correct;
  const { node } = readWrittenAnswer(correct);
  return node?.kind === "value" ? node.value : correct;
}

function inputDraft(source: AnswerRecord, fallback: unknown = "", part = false): InputDraft {
  const stored = source.correct ?? fallback;
  const list = source.type === "multiple_answer" || Array.isArray(stored);
  const group = groupedAnswers(stored);
  const single = group ? answerText(undefined, group) : stored && typeof stored === "object" ? "" : String(stored);
  const accepted = list ? undefined : acceptedAnswers({ ...source, correct: stored });
  const picked = source.inputType === "time" || source.inputType === "date";
  const correct = accepted && !picked ? formatAnswerNotation({ kind: "value", inputType: source.inputType === "number" || accepted.every(value => NUMBER.test(value)) && source.inputType !== "text" ? "number" : "text", value: accepted[0]!, accepted })
    : list ? listText((Array.isArray(stored) ? stored : [stored]).map(String).filter(Boolean), source.orderRequired === true)
    : source.inputType === "dropdown" ? single : literalText(single);
  // What players use when no type is stored: text inside several inputs, numbers for a list, otherwise the value decides.
  const inputType = part ? source.inputType ?? "text" : list ? source.inputType === "text" ? "text" : "number" : source.inputType;
  const options = (Array.isArray(source.options) ? source.options as IQuizInputOption[] : [])
    .map(option => ({ value: option.value, textEn: option.text_en ?? (option.text_vn ? "" : option.value), textVn: option.text_vn ?? "" }));
  return {
    labelEn: text(source.label_en), labelVn: text(source.label_vn), unit: text(source.unit), unitVn: text(source.unit_vn),
    inputType: correct || inputType ? resolveQuizAnswerInputType({ type: list ? "input" : text(source.type) || "input", correct: accepted?.[0] ?? correct, inputType }) : "number",
    correct, ...(accepted && picked ? { accepted } : {}), timeFormat: source.timeFormat === "12h" ? "12h" : "24h", options, correctOption: Math.max(0, options.findIndex(option => option.value === correct)),
  };
}

/** The items; when the order counts, with the right ones first, in their order. */
function orderItems(answer: AnswerRecord): OrderItemDraft[] {
  if (!isItemAnswer(answer)) return [];
  const correct = (Array.isArray(answer.correct) ? answer.correct : []).map(String);
  const position = (value: string) => { if (answer.orderRequired !== true) return 0; const index = correct.indexOf(value); return index < 0 ? correct.length : index; };
  return [...answer.options as IQuizInputOption[]].sort((left, right) => position(left.value) - position(right.value))
    .map(option => ({ value: option.value, textEn: option.text_en ?? (option.text_vn ? "" : option.value), textVn: option.text_vn ?? "", used: correct.includes(option.value) }));
}

export function inputAnswerDraft(question: { text_en?: unknown; text_vn?: unknown; explanation?: unknown; answer: AnswerRecord }): InputAnswerDraft {
  const isImage = question.answer.type === "image";
  // The other kinds of answer start empty instead of with the picture's reference.
  const answer = isImage ? { ...question.answer, correct: "" } : question.answer;
  const explanationImages = (question.explanation as { images?: unknown } | undefined)?.images;
  const correct = Array.isArray(answer.correct) ? answer.correct.map(String) : [];
  const labelled = questionLabelledAnswers({ ...question, answer } as Parameters<typeof questionLabelledAnswers>[0]);
  const parts = answer.type === "multiple_input" && Array.isArray(answer.inputs) ? answer.inputs as AnswerRecord[] : undefined;
  const list = answer.type === "multiple_answer";
  const inputs = labelled
    ? labelled.map(({ label, value }) => ({ ...inputDraft({ correct: value, unit: answer.unit, unit_vn: answer.unit_vn }), labelEn: answerLabelText(label) }))
    : parts ? parts.map((part, index) => ({ ...inputDraft(part, correct[index], true), source: part }))
      : [inputDraft(answer)];
  // The list view has no label or unit, so a list with one opens as the single input it was written in.
  const presented = ["label_en", "label_vn", "unit", "unit_vn"].some(key => text(answer[key]));
  return {
    mode: isImage ? "image" : isItemAnswer(answer) ? "order" : labelled || parts ? "inputs" : list && !presented ? "list" : "single",
    written: "",
    unit: text(answer.unit),
    unitVn: text(answer.unit_vn),
    promptEn: text(answer.prompt_en),
    promptVn: text(answer.prompt_vn),
    inputs,
    values: list && !labelled ? correct : [],
    valueType: list && answer.inputType !== "text" ? "number" : "text",
    orderRequired: answer.orderRequired === true,
    separator: text(answer.separator),
    items: orderItems(answer),
    questionText: [question.text_en, question.text_vn].map(value => Array.isArray(value) ? value.join("\n") : text(value)).join("\n"),
    image: isImage ? text(question.answer.correct) : text(Array.isArray(explanationImages) ? explanationImages[0] : undefined),
  };
}

/** "5^273, 3^455" is two items. A comma inside a number, "1,000", does not separate. */
const splitItems = (value: string) => value.split(/[;→<>]|,(?!\d{3}(?!\d))/).map(item => item.trim()).filter(Boolean);

/** The values entered so far as items. A value the question writes as a formula, such as `$5^{273}$`, gets that formula. */
function itemsFromAnswer(draft: InputAnswerDraft, entered: string[]): OrderItemDraft[] {
  const [first] = draft.inputs;
  if (draft.mode === "single" && first?.inputType === "dropdown")
    return first.options.map((option, index) => ({ ...option, value: undefined, used: index === first.correctOption }));
  const formulas = new Map((hideMoneyDollars(draft.questionText).match(/\$[^$\n]+\$/g) ?? []).map(formula => [plainOrderItemText(formula)?.replace(/\s/g, ""), formula]));
  const values = [...new Set(entered.length === 1 ? splitItems(entered[0]!) : entered)];
  const items = values.map(value => ({ ...emptyOrderItem(), textEn: formulas.get(value.replace(/\s/g, "")) ?? value }));
  while (items.length < 2) items.push(emptyOrderItem());
  return items;
}

/** The answer editor's draft: in the answer notation, unless that would leave out a part of the answer. */
export function openedAnswerDraft(question: AnswerQuestion & { explanation?: unknown }): InputAnswerDraft {
  const draft = inputAnswerDraft(question);
  return !text(question.answer.correct).trim() && question.answer.type === "input" || isWritable(question)
    ? { ...draft, mode: "written", written: writtenAnswer(question) } : draft;
}

/** Whether the answer can be written again without losing its verifier or the question text of its inputs. */
export const canWriteAnswer = (answer: AnswerRecord): boolean => answer.verify === undefined
  && !(Array.isArray(answer.inputs) && answer.inputs.some((part: AnswerRecord) => text(part.question_en).trim() || text(part.question_vn).trim() || part.solutionRequired));

/** Switches the kind of answer as `withAnswerMode` does, also to and from the notation. */
export function switchedAnswerDraft(draft: InputAnswerDraft, mode: InputAnswerMode, question: AnswerQuestion): InputAnswerDraft {
  if (mode === draft.mode) return draft;
  if (mode === "written") {
    const answer = draftProblem(draft) ? undefined : answerFromDraft(draft, question.answer);
    return { ...draft, mode, written: answer ? writtenAnswer({ ...question, answer }) : draft.written,
      ...(answer ? { unit: text(answer.unit), unitVn: text(answer.unit_vn) } : {}) };
  }
  if (draft.mode !== "written") return withAnswerMode(draft, mode);
  if (draftProblem(draft)) return withAnswerMode({ ...draft, mode: "single", inputs: [emptyInput()], values: [] }, mode);
  const next = inputAnswerDraft({ ...question, answer: answerFromDraft(draft, question.answer) });
  return withAnswerMode({ ...next, written: draft.written, image: draft.image, items: next.items.length ? next.items : draft.items }, mode);
}

/** Switches the kind of answer, carrying over the values already entered. */
export function withAnswerMode(draft: InputAnswerDraft, mode: InputAnswerMode): InputAnswerDraft {
  if (mode === draft.mode) return draft;
  if (draft.mode === "order" && mode !== "image") {
    // As a list first, with the items as a student would type them.
    const values = draft.items.filter(item => item.used).map(item => {
      const own = item.textEn.trim() || item.textVn.trim();
      return plainOrderItemText(own) ?? item.value ?? own;
    }).filter(Boolean);
    const list: InputAnswerDraft = { ...draft, mode: "list", inputs: [], values, separator: "",
      valueType: values.length && values.every(value => NUMBER.test(value)) ? "number" : "text" };
    return withAnswerMode(list, mode);
  }
  const next = { ...draft, mode, inputs: [...draft.inputs] };
  const entered = draft.mode === "list" ? draft.values : draft.inputs.flatMap(input => inputValues(input) ?? (correctOf(input) ? [correctOf(input)] : []));
  if (mode === "list" && !draft.values.length) {
    next.values = [...new Set(entered)];
    next.valueType = next.values.every(value => NUMBER.test(value)) ? "number" : "text";
    next.orderRequired = draft.inputs.length === 1 && writtenList(draft.inputs[0]!.correct)?.ordered === true;
  }
  if (mode === "order") {
    if (!draft.items.length) next.items = itemsFromAnswer(draft, entered);
    // Typed values are an order to pick, unless they were written as a list in any order.
    next.orderRequired = draft.mode === "list" ? draft.orderRequired : writtenList(draft.inputs[0]?.correct ?? "")?.ordered ?? true;
  }
  if (mode === "single" && draft.mode === "list" && draft.values.length)
    next.inputs = [{ ...(draft.inputs[0] ?? emptyInput()), correct: draft.values.length > 1 ? listText(draft.values, draft.orderRequired) : literalText(draft.values[0]!),
      inputType: draft.valueType }];
  if (mode === "single" && !next.inputs.length) next.inputs = [emptyInput()];
  if (mode === "inputs") {
    if (draft.mode === "list" && draft.inputs.length < 2)
      next.inputs = entered.map(value => ({ ...emptyInput(), correct: value, inputType: resolveQuizAnswerInputType({ type: "input", correct: value }) }));
    while (next.inputs.length < 2) next.inputs.push(emptyInput());
  }
  return next;
}

export function withInputType(input: InputDraft, inputType: QuizInputType): InputDraft {
  if (inputType === input.inputType) return input;
  if (inputType === "dropdown" && !input.options.length)
    return { ...input, inputType, options: [{ textEn: input.correct, textVn: "" }, { textEn: "", textVn: "" }], correctOption: 0 };
  const correct = correctOf(input);
  // "12:08 p.m." typed as text becomes the picked time, and back.
  if (inputType === "time") return { ...input, inputType, ...(isTimeAnswer(correct)
    ? { correct: normalizedTimeAnswer(correct), timeFormat: hasTimePeriod(correct) ? "12h" : input.timeFormat } : { correct: "" }) };
  return { ...input, inputType, ...(input.inputType === "dropdown" ? { correct } : input.inputType === "time" ? { correct: timeAnswerText(correct, input.timeFormat) } : {}) };
}

/** The stored options. An option's value is its own text when that is plain, so it stays readable in older apps. */
function storedOptions(options: InputOptionDraft[]): IQuizInputOption[] {
  return options.map((option, index) => {
    const textEn = option.textEn.trim();
    const textVn = option.textVn.trim();
    const own = textEn || textVn;
    const value = own && !MARKUP.test(own) ? own : option.value && MARKUP.test(own) && !MARKUP.test(option.value) ? option.value : `Option ${index + 1}`;
    return { value, ...(textEn ? { text_en: textEn } : {}), ...(textVn ? { text_vn: textVn } : {}) };
  });
}

function correctOf(input: InputDraft): string {
  return input.inputType === "dropdown" ? storedOptions(input.options)[input.correctOption]?.value ?? "" : writtenAccepted(input)?.[0] ?? plainText(input.correct.trim());
}

export function inputProblem(input: InputDraft): InputAnswerProblem | undefined {
  if (input.inputType === "dropdown") {
    if (input.options.length < 2 || input.options.some(option => !option.textEn.trim() && !option.textVn.trim())
      || !input.options[input.correctOption]) return "options";
    const values = storedOptions(input.options).map(option => option.value.toLocaleLowerCase());
    return new Set(values).size < values.length ? "duplicateOptions" : undefined;
  }
  const correct = input.correct.trim();
  if (!correct) return "correct";
  const list = writtenList(correct);
  if (list) {
    if (!inputValues(input)) return "listType";
    if (list.problem) return list.problem === "duplicateItem" ? "duplicateValues" : list.problem === "empty" || list.problem === "emptyItem" ? "values" : "listValues";
    return input.inputType === "number" && list.values.some(value => !NUMBER.test(value)) ? "listNumber" : undefined;
  }
  const accepted = writtenAccepted(input);
  if (accepted) return input.inputType === "number" && !accepted.every(value => NUMBER.test(value)) ? "number" : undefined;
  // Also "x = 3, y = 10": one box for each value.
  if (input.inputType === "number" && !(labelledAnswers(correct)?.map(({ value }) => value) ?? [correct]).every(value => NUMBER.test(value))) return "number";
  return input.inputType === "time" && !isTimeAnswer(correct) ? "time" : undefined;
}

/** The stored form of the items: the used ones in order, then the others. In any order they stay as they are listed. */
const storedItems = (items: OrderItemDraft[], ordered: boolean) => {
  const all = items.map(item => ({ used: item.used, item: { value: item.value, text_en: item.textEn, text_vn: item.textVn } }));
  const stored = (used: boolean) => all.filter(entry => entry.used === used).map(({ item }) => item);
  return ordered ? orderAnswer(stored(true), stored(false)) : pickAnswer(all.map(({ item }) => item), stored(true));
};

export function orderProblem(items: OrderItemDraft[]): InputAnswerProblem | undefined {
  if (items.length < 2 || items.some(item => !item.textEn.trim() && !item.textVn.trim())) return "orderItems";
  if (!items.some(item => item.used)) return "orderUsed";
  try { storedItems(items, true); } catch { return "orderDuplicates"; }
  return undefined;
}

export function draftProblem(draft: InputAnswerDraft): boolean {
  if (draft.mode === "written") return readWrittenAnswer(draft.written).problem !== undefined;
  if (draft.mode === "image") return !draft.image;
  if (draft.mode === "order") return orderProblem(draft.items) !== undefined;
  if (draft.mode === "list") return !draft.values.length || (draft.valueType === "number" && draft.values.some(value => !NUMBER.test(value)));
  return (draft.mode === "single" ? draft.inputs.slice(0, 1) : draft.inputs).some(input => inputProblem(input) !== undefined);
}

function storedInput(input: InputDraft, source: AnswerRecord, part = false): AnswerRecord {
  const list = inputValues(input);
  const ordered = writtenList(input.correct)?.ordered === true;
  const correct = list ?? correctOf(input);
  const accepted = list ? undefined : writtenAccepted(input) ?? acceptedAnswers({ correct, accepted: input.accepted });
  // One box for each label: `{ x: "6", y: "5" }`, shown here as "x = 6, y = 5".
  const group = !list && groupedAnswers(source.correct) ? groupFromText(input.correct) : undefined;
  // Without a stored type, players take a part as text and infer a single input from its value.
  const inferred = !part ? resolveQuizAnswerInputType({ type: "input", correct }) : input.source ? "text" : undefined;
  return {
    correct: group ?? (!Array.isArray(correct) && String(source.correct) === correct && typeof source.correct === "number" ? source.correct : correct),
    ...(accepted ? { accepted } : {}),
    ...(list || source.inputType !== undefined || input.inputType !== inferred ? { inputType: input.inputType } : {}),
    ...(input.labelEn.trim() ? { label_en: input.labelEn.trim() } : {}),
    ...(input.labelVn.trim() ? { label_vn: input.labelVn.trim() } : {}),
    ...(input.unit.trim() ? { unit: input.unit.trim() } : {}),
    ...(input.unitVn.trim() ? { unit_vn: input.unitVn.trim() } : {}),
    ...(input.inputType === "dropdown" ? { options: storedOptions(input.options) } : {}),
    ...(input.inputType === "time" && input.timeFormat === "12h" ? { timeFormat: input.timeFormat } : {}),
    ...(list && (ordered || source.orderRequired !== undefined) ? { orderRequired: ordered } : {}),
    ...(list && source.separator ? { separator: source.separator } : {}),
    // Several right answers: the verifier still decides, and the values are its sample.
    ...(list && source.verify !== undefined ? { verify: source.verify } : {}),
  };
}

/** Inputs that only carry a letter, from the question text or its picture, are stored by letter: `{ a: "11", b: "12" }`. */
function letteredAnswer(inputs: InputDraft[]): AnswerRecord | undefined {
  const [first] = inputs;
  const letters = inputs.map(input => /^(?:[a-z](?=\)$)|[A-Z](?=:$)|[A-Za-z] =$)/.exec(input.labelEn.trim())?.[0]);
  const plain = inputs.every((input, index) => letters[index] && !input.source && !inputValues(input) && !writtenAccepted(input) && !input.labelVn.trim()
    && input.unit === first?.unit && input.unitVn === first.unitVn && correctOf(input)
    && input.inputType === resolveQuizAnswerInputType({ type: "input", correct: correctOf(input) }));
  if (!plain || new Set(letters).size < inputs.length) return undefined;
  const variables = letters.filter(letter => letter!.endsWith("=")).length;
  if (variables && variables < letters.length) return undefined;
  // Variables are stored as written, "a = 1, b = 2", as long as that reads back as the same inputs.
  const parts = inputs.map((input, index) => ({ label: letters[index]!, value: correctOf(input) }));
  const written = variables ? answerText(undefined, parts) : undefined;
  if (written && JSON.stringify(labelledAnswers(written)) !== JSON.stringify(parts)) return undefined;
  return {
    correct: written ?? Object.fromEntries(parts.map(({ label, value }) => [label, value])),
    ...(first!.unit.trim() ? { unit: first!.unit.trim() } : {}),
    ...(first!.unitVn.trim() ? { unit_vn: first!.unitVn.trim() } : {}),
  };
}

export function answerFromDraft(draft: InputAnswerDraft, original: AnswerRecord): AnswerRecord {
  const { prompt_en: _en, prompt_vn: _vn, ...kept } = original;
  return { ...answerValues(draft, kept), ...(draft.promptEn.trim() ? { prompt_en: draft.promptEn.trim() } : {}), ...(draft.promptVn.trim() ? { prompt_vn: draft.promptVn.trim() } : {}) };
}

function answerValues(draft: InputAnswerDraft, original: AnswerRecord): AnswerRecord {
  const wasList = original.type === "multiple_answer";
  const rest = omit(original, new Set([...editedKeys, "inputs", "anyOrder", "choices", "otherChoiceKey", ...listKeys]));
  if (draft.mode === "written") {
    const { node, problem } = readWrittenAnswer(draft.written);
    if (problem) throw new Error(`The written answer cannot be read: ${problem}.`);
    const stored = storedWrittenAnswer(node, { ...original, unit: draft.unit.trim(), unit_vn: draft.unitVn.trim() });
    // A number keeps its stored type when it did not change.
    return { ...rest, ...stored, ...(typeof original.correct === "number" && stored.correct === String(original.correct) ? { correct: original.correct } : {}) };
  }
  if (draft.mode === "image") {
    const { solutionRequired: _, ...kept } = rest;
    return { ...kept, type: "image", correct: draft.image };
  }
  if (draft.mode === "order") return { ...rest, ...storedItems(draft.items, draft.orderRequired) };
  if (draft.mode === "list") return {
    ...rest, type: "multiple_answer", correct: draft.values, inputType: draft.valueType,
    ...(draft.orderRequired || original.orderRequired !== undefined ? { orderRequired: draft.orderRequired } : {}),
    ...(draft.separator ? { separator: draft.separator } : {}),
    // Several right answers: the verifier still decides, and the values are its sample.
    ...(wasList && original.verify !== undefined ? { verify: original.verify } : {}),
  };
  if (draft.mode === "single")
  {
    const input = draft.inputs[0] ?? emptyInput();
    return { ...rest, type: inputValues(input) ? "multiple_answer" : "input", ...storedInput(input, original) };
  }
  const lettered = letteredAnswer(draft.inputs);
  // A verifier marks all inputs together, so it stays while they are the same ones.
  const before = questionLabelledAnswers({ answer: original } as Parameters<typeof questionLabelledAnswers>[0])
    ?? (original.type === "multiple_input" && Array.isArray(original.inputs) ? original.inputs : undefined);
  const verify = original.verify !== undefined && before?.length === draft.inputs.length ? { verify: original.verify } : {};
  if (lettered) return { ...rest, type: "input", ...lettered, ...verify };
  const inputs = draft.inputs.map((input): AnswerRecord => {
    const source = input.source ?? {};
    return { ...omit(source, inputKeys), ...(inputValues(input) ? { type: "multiple_answer" } : {}), ...storedInput(input, source, true) };
  });
  return {
    ...rest, type: "multiple_input", inputs,
    correct: inputs.map(input => input.correct && typeof input.correct === "object" ? JSON.stringify(input.correct) : String(input.correct)),
    ...verify,
    ...(original.anyOrder === true ? { anyOrder: true } : {}),
  };
}
