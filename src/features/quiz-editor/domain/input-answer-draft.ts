import { answerLabelText, answerText, isOrderAnswer, labelledAnswers, orderAnswer, plainOrderItemText, questionLabelledAnswers, resolveQuizAnswerInputType, type IQuizInputOption, type QuizInputType } from "@tnp/getgo-logics/domain";

type AnswerRecord = Record<string, unknown>;
export type InputAnswerMode = "single" | "list" | "inputs" | "order" | "image";
export interface InputOptionDraft { value?: string; textEn: string; textVn: string }

/** One item of a pick-in-order answer. The used ones, from top to bottom, are the right order. */
export interface OrderItemDraft extends InputOptionDraft { used: boolean }

/** One input as the answer editor shows it. */
export interface InputDraft {
  labelEn: string;
  labelVn: string;
  unit: string;
  unitVn: string;
  inputType: QuizInputType;
  /** For several values in one input, a list: `[1, 5, 7]`. */
  correct: string;
  /** For a list: whether the order of its values counts. */
  orderRequired: boolean;
  options: InputOptionDraft[];
  /** The right option of a dropdown. */
  correctOption: number;
  /** The stored part, for its question text and other settings. */
  source?: AnswerRecord;
}

export interface InputAnswerDraft {
  mode: InputAnswerMode;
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

export type InputAnswerProblem = "correct" | "number" | "time" | "options" | "duplicateOptions" | "values" | "listNumber" | "listType" | "duplicateValues"
  | "orderItems" | "orderUsed" | "orderDuplicates";

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const TIME = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
const MARKUP = /[\\`*_$~!<>[\]#|]/;
const text = (value: unknown) => typeof value === "string" ? value : "";
const editedKeys = new Set(["type", "correct", "inputType", "label_en", "label_vn", "unit", "unit_vn", "options"]);
/** Settings that only a list of values has. */
const listKeys = ["orderRequired", "separator", "verify"];
const inputKeys = new Set([...editedKeys, ...listKeys]);
const omit = (record: AnswerRecord, keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));

export const emptyInput = (): InputDraft => ({
  labelEn: "", labelVn: "", unit: "", unitVn: "", inputType: "number", correct: "", orderRequired: false, options: [], correctOption: 0,
});

export const emptyOrderItem = (used = true): OrderItemDraft => ({ textEn: "", textVn: "", used });

const isList = (value: string) => /^\[[^]*\]$/.test(value.trim());

/** The values written as `[1, 5, 7]`; a value in quotes may hold a comma. Undefined when the input takes one value. */
export function inputValues(input: Pick<InputDraft, "correct" | "inputType">): string[] | undefined {
  if (!isList(input.correct) || (input.inputType !== "text" && input.inputType !== "number")) return undefined;
  return (input.correct.trim().slice(1, -1).match(/\s*"(?:[^"\\]|\\.)*"\s*(?=[,;]|$)|[^,;]+/g) ?? []).map(item => {
    const value = item.trim();
    if (!/^".*"$/s.test(value)) return value;
    try { return String(JSON.parse(value)).trim(); } catch { return value; }
  }).filter(Boolean);
}

const listText = (values: string[]) => `[${values.map(value => /[,;"]/.test(value) ? JSON.stringify(value) : value).join(", ")}]`;

function inputDraft(source: AnswerRecord, fallback: unknown = "", part = false): InputDraft {
  const stored = source.correct ?? fallback;
  const list = source.type === "multiple_answer" || Array.isArray(stored);
  const correct = list ? listText((Array.isArray(stored) ? stored : [stored]).map(String).filter(Boolean))
    : stored && typeof stored === "object" ? "" : String(stored);
  // What players use when no type is stored: text inside several inputs, numbers for a list, otherwise the value decides.
  const inputType = part ? source.inputType ?? "text" : list ? source.inputType === "text" ? "text" : "number" : source.inputType;
  const options = (Array.isArray(source.options) ? source.options as IQuizInputOption[] : [])
    .map(option => ({ value: option.value, textEn: option.text_en ?? (option.text_vn ? "" : option.value), textVn: option.text_vn ?? "" }));
  return {
    labelEn: text(source.label_en), labelVn: text(source.label_vn), unit: text(source.unit), unitVn: text(source.unit_vn),
    inputType: correct || inputType ? resolveQuizAnswerInputType({ type: list ? "input" : text(source.type) || "input", correct, inputType }) : "number",
    correct, orderRequired: source.orderRequired === true, options, correctOption: Math.max(0, options.findIndex(option => option.value === correct)),
  };
}

/** The items with the right ones first, in their order. */
function orderItems(answer: AnswerRecord): OrderItemDraft[] {
  if (!isOrderAnswer(answer)) return [];
  const correct = (Array.isArray(answer.correct) ? answer.correct : []).map(String);
  const position = (value: string) => { const index = correct.indexOf(value); return index < 0 ? correct.length : index; };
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
    mode: isImage ? "image" : isOrderAnswer(answer) ? "order" : labelled || parts ? "inputs" : list && !presented ? "list" : "single",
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
  const formulas = new Map((draft.questionText.match(/\$[^$\n]+\$/g) ?? []).map(formula => [plainOrderItemText(formula)?.replace(/\s/g, ""), formula]));
  const values = [...new Set(entered.length === 1 ? splitItems(entered[0]!) : entered)];
  const items = values.map(value => ({ ...emptyOrderItem(), textEn: formulas.get(value.replace(/\s/g, "")) ?? value }));
  while (items.length < 2) items.push(emptyOrderItem());
  return items;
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
    const list: InputAnswerDraft = { ...draft, mode: "list", inputs: [], values, orderRequired: true, separator: "",
      valueType: values.length && values.every(value => NUMBER.test(value)) ? "number" : "text" };
    return withAnswerMode(list, mode);
  }
  const next = { ...draft, mode, inputs: [...draft.inputs] };
  const entered = draft.mode === "list" ? draft.values : draft.inputs.flatMap(input => inputValues(input) ?? (correctOf(input) ? [correctOf(input)] : []));
  if (mode === "list" && !draft.values.length) {
    next.values = [...new Set(entered)];
    next.valueType = next.values.every(value => NUMBER.test(value)) ? "number" : "text";
  }
  if (mode === "order" && !draft.items.length) next.items = itemsFromAnswer(draft, entered);
  if (mode === "single" && draft.mode === "list" && draft.values.length)
    next.inputs = [{ ...(draft.inputs[0] ?? emptyInput()), correct: draft.values.length > 1 ? listText(draft.values) : draft.values[0]!,
      inputType: draft.valueType, orderRequired: draft.orderRequired }];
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
  return { ...input, inputType, ...(input.inputType === "dropdown" ? { correct: correctOf(input) } : {}) };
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
  return input.inputType === "dropdown" ? storedOptions(input.options)[input.correctOption]?.value ?? "" : input.correct.trim();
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
  if (isList(correct)) {
    const values = inputValues(input);
    if (!values) return "listType";
    if (!values.length) return "values";
    if (input.inputType === "number" && values.some(value => !NUMBER.test(value))) return "listNumber";
    // Players drop a value that is entered twice, so such an answer could never be given.
    return new Set(values).size < values.length ? "duplicateValues" : undefined;
  }
  // Also "x = 3, y = 10": one box for each value.
  if (input.inputType === "number" && !(labelledAnswers(correct)?.map(({ value }) => value) ?? [correct]).every(value => NUMBER.test(value))) return "number";
  return input.inputType === "time" && !TIME.test(correct) ? "time" : undefined;
}

/** The stored form of the items: the used ones in order, then the others. */
const storedOrder = (items: OrderItemDraft[]) => {
  const stored = (used: boolean) => items.filter(item => item.used === used).map(item => ({ value: item.value, text_en: item.textEn, text_vn: item.textVn }));
  return orderAnswer(stored(true), stored(false));
};

export function orderProblem(items: OrderItemDraft[]): InputAnswerProblem | undefined {
  if (items.length < 2 || items.some(item => !item.textEn.trim() && !item.textVn.trim())) return "orderItems";
  if (!items.some(item => item.used)) return "orderUsed";
  try { storedOrder(items); } catch { return "orderDuplicates"; }
  return undefined;
}

export function draftProblem(draft: InputAnswerDraft): boolean {
  if (draft.mode === "image") return !draft.image;
  if (draft.mode === "order") return orderProblem(draft.items) !== undefined;
  if (draft.mode === "list") return !draft.values.length || (draft.valueType === "number" && draft.values.some(value => !NUMBER.test(value)));
  return (draft.mode === "single" ? draft.inputs.slice(0, 1) : draft.inputs).some(input => inputProblem(input) !== undefined);
}

function storedInput(input: InputDraft, source: AnswerRecord, part = false): AnswerRecord {
  const list = inputValues(input);
  const correct = list ?? correctOf(input);
  // Without a stored type, players take a part as text and infer a single input from its value.
  const inferred = !part ? resolveQuizAnswerInputType({ type: "input", correct }) : input.source ? "text" : undefined;
  return {
    correct: !Array.isArray(correct) && String(source.correct) === correct && typeof source.correct === "number" ? source.correct : correct,
    ...(list || source.inputType !== undefined || input.inputType !== inferred ? { inputType: input.inputType } : {}),
    ...(input.labelEn.trim() ? { label_en: input.labelEn.trim() } : {}),
    ...(input.labelVn.trim() ? { label_vn: input.labelVn.trim() } : {}),
    ...(input.unit.trim() ? { unit: input.unit.trim() } : {}),
    ...(input.unitVn.trim() ? { unit_vn: input.unitVn.trim() } : {}),
    ...(input.inputType === "dropdown" ? { options: storedOptions(input.options) } : {}),
    ...(list && (input.orderRequired || source.orderRequired !== undefined) ? { orderRequired: input.orderRequired } : {}),
    ...(list && source.separator ? { separator: source.separator } : {}),
    // Several right answers: the verifier still decides, and the values are its sample.
    ...(list && source.verify !== undefined ? { verify: source.verify } : {}),
  };
}

/** Inputs that only carry a letter, from the question text or its picture, are stored by letter: `{ a: "11", b: "12" }`. */
function letteredAnswer(inputs: InputDraft[]): AnswerRecord | undefined {
  const [first] = inputs;
  const letters = inputs.map(input => /^(?:[a-z](?=\)$)|[A-Z](?=:$)|[A-Za-z] =$)/.exec(input.labelEn.trim())?.[0]);
  const plain = inputs.every((input, index) => letters[index] && !input.source && !inputValues(input) && !input.labelVn.trim()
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
  const wasList = original.type === "multiple_answer";
  const rest = omit(original, new Set([...editedKeys, "inputs", "choices", "otherChoiceKey", ...listKeys]));
  if (draft.mode === "image") {
    const { solutionRequired: _, ...kept } = rest;
    return { ...kept, type: "image", correct: draft.image };
  }
  if (draft.mode === "order") return { ...rest, ...storedOrder(draft.items) };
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
    correct: inputs.map(input => Array.isArray(input.correct) ? JSON.stringify(input.correct) : String(input.correct)),
    ...verify,
  };
}
