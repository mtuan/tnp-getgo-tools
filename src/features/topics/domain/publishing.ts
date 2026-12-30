import { acceptedAnswers, groupedAnswers, isItemAnswer, isTimeAnswer, labelledAnswers, QUIZ_INPUT_TYPES, QUIZ_TIME_FORMATS, type IQuizInputOption, type IQuizInputPresentation, type QuizInputType, type QuizTimeFormat } from "@tnp/getgo-logics/domain";
import { createHash } from "node:crypto";
import { QUIZ_ANSWER_TYPES, type IQuizAnswer } from "@tnp/getgo-logics";
import type { QuizQuestionRecord } from "../../../shared/domain/models.js";
import { withCleanVietnameseChoices } from "../../quiz-editor/domain/vietnamese-choices.js";
import { sanitizeVietnamesePronunciationQuestion } from "../../quiz-editor/domain/pronunciation-safety.js";

const quizAnswerTypes = new Set<string>([...QUIZ_ANSWER_TYPES, "multiple_answer"]);

export interface PublishedContestQuestion {
  question_no: number;
  category?: string;
  text_en: string | string[];
  text_vn?: string | string[];
  image_datas?: string[];
  explanation?: { en: string; vi?: string };
  answer: IQuizInputPresentation & {
    type: IQuizAnswer["type"];
    correct: string | number | string[] | Record<string, string>;
    prompt_en?: string;
    prompt_vn?: string;
    inputType?: QuizInputType;
    solutionRequired?: boolean;
    orderRequired?: boolean;
    separator?: string;
    choices?: Record<string, string | number | Record<string, unknown>>;
    choices_vn?: Record<string, string>;
    inputs?: Array<IQuizInputPresentation & {
      question_en?: string;
      question_vn?: string;
      type?: "input" | "multiple_answer";
      correct?: string | string[] | Record<string, string>;
      inputType?: QuizInputType;
      orderRequired?: boolean;
      separator?: string;
      unit?: string;
      solutionRequired?: boolean;
    }>;
    /** Each input's right answer counts in any of the inputs. */
    anyOrder?: boolean;
    unit?: string;
    otherChoiceKey?: string;
    fixed?: boolean;
    format?: { $type: "function"; source: string };
    verify?: { $type: "function"; source: string };
  };
  dynamic?: {
    paramsGeneratorTs: string;
    questionGeneratorTs: string;
    originParamsTs: string;
    explanationGeneratorTs: string;
  };
}

export interface PublishedAlphabetQuestion {
  question_no: number;
  type: "alphabet";
  letter: string;
  uppercase: string;
  lowercase: string;
  pronunciation?: string;
}

export interface PublishedPronunciationQuestion {
  question_no: number;
  type: "pronunciation-sound";
  title?: string;
  [key: string]: unknown;
}

export type PublishedQuestion =
  PublishedContestQuestion | PublishedAlphabetQuestion | PublishedPronunciationQuestion;

export function hashPublishedQuiz(
  metadata: { title: string; icon?: string; grade: string | null; round: string | null; year: string | null; supportedLanguages?: Array<"en" | "vi"> },
  questionHash: string,
): string {
  return createHash("sha256").update(JSON.stringify({
    title: metadata.title,
    icon: metadata.icon ?? null,
    grade: metadata.grade,
    round: metadata.round,
    year: metadata.year,
    supportedLanguages: metadata.supportedLanguages ?? ["en", "vi"],
    questionHash,
  })).digest("hex");
}

function text(
  value: unknown,
  field: string,
  required = false,
): string | string[] | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((item) => typeof item === "string"))
    return [...value];
  if (!required && value === undefined) return undefined;
  throw new Error(`${field} must be text or an array of text.`);
}

function plainRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${field} must be an object.`);
  return value as Record<string, unknown>;
}

/** The label, Vietnamese unit and options (of a dropdown or a pick-in-order answer) of one input. */
function inputPresentation(input: Record<string, unknown>, correct: unknown, field: string): IQuizInputPresentation {
  const result: IQuizInputPresentation = {};
  for (const key of ["label_en", "label_vn", "unit_vn"] as const) {
    const value = input[key];
    if (value !== undefined && typeof value !== "string") throw new Error(`${field} ${key} is invalid.`);
    if (value) result[key] = value;
  }
  const accepted = acceptedAnswers({ ...input, correct });
  if (accepted) {
    if (input.inputType === "time" && !accepted.every(isTimeAnswer)) throw new Error(`${field} has a right answer that is not a time such as 08:30.`);
    result.accepted = accepted;
  }
  if (input.inputType === "time") {
    if (typeof correct !== "string" || !isTimeAnswer(correct)) throw new Error(`${field} correct answer is not a time such as 08:30.`);
    if (input.timeFormat !== undefined && !QUIZ_TIME_FORMATS.includes(input.timeFormat as QuizTimeFormat)) throw new Error(`${field} timeFormat is invalid.`);
    if (input.timeFormat === "12h") result.timeFormat = "12h";
    return result;
  }
  const order = isItemAnswer(input);
  if (input.inputType !== "dropdown" && !order) return result;
  const options = input.options as IQuizInputOption[] | undefined;
  if (!Array.isArray(options) || options.length < 2 || !options.every(option => option && typeof option.value === "string" && option.value.trim()))
    throw new Error(`${field} ${order ? "pick from items" : "dropdown"} requires at least two options.`);
  if (!(Array.isArray(correct) ? correct : [correct]).every(value => options.some(option => option.value === String(value))))
    throw new Error(`${field} correct answer is not one of its options.`);
  result.options = options.map(({ value, text_en, text_vn }) => ({ value, ...(text_en ? { text_en } : {}), ...(text_vn ? { text_vn } : {}) }));
  return result;
}

export function sanitizePublishedQuestion(
  record: QuizQuestionRecord,
): PublishedQuestion {
  const questionNo = Number(record.question_no);
  if (!Number.isInteger(questionNo) || questionNo < 1)
    throw new Error("question_no must be a positive integer.");
  if (record.type === "alphabet") {
    const required = (value: unknown, field: string): string => {
      if (typeof value !== "string" || !value.trim())
        throw new Error(`Question ${questionNo} ${field} is required.`);
      return value;
    };
    return {
      question_no: questionNo,
      type: "alphabet",
      letter: required(record.letter, "letter"),
      uppercase: required(record.uppercase, "uppercase"),
      lowercase: required(record.lowercase, "lowercase"),
      ...(typeof record.pronunciation === "string" && record.pronunciation
        ? { pronunciation: record.pronunciation }
        : {}),
    };
  }
  if (record.type === "pronunciation-sound") {
    const safe = sanitizeVietnamesePronunciationQuestion(record);
    return { question_no: questionNo, type: safe.type, title: safe.title, letter: safe.letter, tones: safe.tones, sounds: safe.sounds };
  }
  const answer = plainRecord(record.answer, `Question ${questionNo} answer`);
  if (typeof answer.type !== "string" || !answer.type)
    throw new Error(`Question ${questionNo} answer.type is required.`);
  if (!quizAnswerTypes.has(answer.type))
    throw new Error(`Question ${questionNo} answer.type ${answer.type} is not supported for publishing.`);
  const labelled = answer.type === "input" && typeof answer.correct === "object" ? labelledAnswers(answer.correct) : undefined;
  const correct = labelled
    ? Object.fromEntries(labelled.map(({ label, value }) => [label, value]))
    : answer.correct as string | number | string[];
  if (!labelled && !(
    typeof correct === "string" ||
    typeof correct === "number" ||
    (Array.isArray(correct) &&
      correct.every((item) => typeof item === "string"))
  )) {
    throw new Error(`Question ${questionNo} answer.correct is invalid.`);
  }
  if (answer.type === "multiple_answer" && (!Array.isArray(correct) || correct.length === 0))
    throw new Error(`Question ${questionNo} multiple answers requires at least one correct value.`);
  if (answer.type === "image" && !(typeof correct === "string" && correct.startsWith("asset:")))
    throw new Error(`Question ${questionNo} image answer needs a picture.`);
  const result: PublishedQuestion = {
    question_no: questionNo,
    text_en: text(record.text_en, `Question ${questionNo} text_en`, true)!,
    answer: { type: answer.type as IQuizAnswer["type"], correct },
  };
  if (typeof record.category === "string") result.category = record.category;
  const textVn = text(record.text_vn, `Question ${questionNo} text_vn`);
  if (textVn !== undefined) result.text_vn = textVn;
  if (record.image_datas !== undefined) {
    if (
      !Array.isArray(record.image_datas) ||
      !record.image_datas.every(
        (item) => typeof item === "string" && item.startsWith("asset:"),
      )
    ) {
      throw new Error(
        `Question ${questionNo} image_datas must contain only asset references.`,
      );
    }
    result.image_datas = [...record.image_datas];
  }
  if (record.explanation !== undefined) {
    const explanation = plainRecord(
      record.explanation,
      `Question ${questionNo} explanation`,
    );
    if (
      typeof explanation.en !== "string" ||
      (explanation.vi !== undefined && typeof explanation.vi !== "string")
    ) {
      throw new Error(`Question ${questionNo} explanation is invalid.`);
    }
    result.explanation = {
      en: explanation.en,
      ...(typeof explanation.vi === "string" ? { vi: explanation.vi } : {}),
    };
  }
  if (answer.choices !== undefined)
    result.answer.choices = structuredClone(
      plainRecord(answer.choices, `Question ${questionNo} answer.choices`),
    ) as PublishedContestQuestion["answer"]["choices"];
  if (answer.choices_vn !== undefined) {
    const vietnamese = plainRecord(answer.choices_vn, `Question ${questionNo} answer.choices_vn`);
    if (!Object.values(vietnamese).every(value => typeof value === "string"))
      throw new Error(`Question ${questionNo} answer.choices_vn is invalid.`);
    const { choices_vn } = withCleanVietnameseChoices({ choices: answer.choices, choices_vn: vietnamese as Record<string, string> });
    if (choices_vn) result.answer.choices_vn = choices_vn;
  }
  if (answer.format !== undefined) {
    const format = plainRecord(
      answer.format,
      `Question ${questionNo} answer.format`,
    );
    if (format.$type !== "function" || typeof format.source !== "string")
      throw new Error(`Question ${questionNo} answer.format is invalid.`);
    result.answer.format = structuredClone(format) as {
      $type: "function";
      source: string;
    };
  }
  if (answer.inputType !== undefined) {
    if (!QUIZ_INPUT_TYPES.includes(answer.inputType as QuizInputType))
      throw new Error(`Question ${questionNo} answer.inputType is invalid.`);
    result.answer.inputType = answer.inputType as QuizInputType;
  }
  for (const key of ["prompt_en", "prompt_vn"] as const) {
    if (answer[key] !== undefined && typeof answer[key] !== "string") throw new Error(`Question ${questionNo} answer.${key} is invalid.`);
    if (answer[key]) result.answer[key] = answer[key] as string;
  }
  if (answer.solutionRequired !== undefined) {
    if (typeof answer.solutionRequired !== "boolean")
      throw new Error(`Question ${questionNo} answer.solutionRequired is invalid.`);
    if (answer.solutionRequired) result.answer.solutionRequired = true;
  }
  if (answer.orderRequired !== undefined) {
    if (answer.type !== "multiple_answer" || typeof answer.orderRequired !== "boolean")
      throw new Error(`Question ${questionNo} answer.orderRequired is invalid.`);
    result.answer.orderRequired = answer.orderRequired;
  }
  if (answer.separator !== undefined) {
    if (answer.type !== "multiple_answer" || typeof answer.separator !== "string")
      throw new Error(`Question ${questionNo} answer.separator is invalid.`);
    if (answer.separator) result.answer.separator = answer.separator;
  }
  if (answer.inputs !== undefined) {
    if (!Array.isArray(answer.inputs))
      throw new Error(`Question ${questionNo} answer.inputs must be an array.`);
    if (answer.type !== "multiple_input")
      throw new Error(`Question ${questionNo} answer.inputs requires answer.type multiple_input.`);
    if (!Array.isArray(correct) || correct.length !== answer.inputs.length || answer.inputs.length < 2)
      throw new Error(`Question ${questionNo} multiple inputs and correct answers must have the same length of at least two.`);
    result.answer.inputs = answer.inputs.map((rawPart, index) => {
      const part = plainRecord(rawPart, `Question ${questionNo} answer.inputs[${index}]`);
      const labelled = [part.label_en, part.label_vn].some(label => typeof label === "string" && label.trim());
      const partCorrect = part.correct ?? correct[index] ?? "";
      const group = groupedAnswers(partCorrect);
      // A group shows its own labels, "x =" and "y =", and lists in any order need none to tell them apart.
      const needsLabel = !labelled && !group && answer.anyOrder !== true && !Array.isArray(partCorrect);
      if (part.question_en === undefined ? needsLabel : typeof part.question_en !== "string" || (!part.question_en.trim() && needsLabel))
        throw new Error(`Question ${questionNo} input part ${index + 1} requires question_en or a label.`);
      if (part.question_vn !== undefined && typeof part.question_vn !== "string")
        throw new Error(`Question ${questionNo} input part ${index + 1} question_vn is invalid.`);
      const partType = part.type === undefined ? "input" : String(part.type);
      if (!['input', 'multiple_answer'].includes(partType))
        throw new Error(`Question ${questionNo} input part ${index + 1} type is invalid.`);
      if (partType === "multiple_answer" && (!Array.isArray(partCorrect) || !partCorrect.length || !partCorrect.every(value => typeof value === "string")))
        throw new Error(`Question ${questionNo} input part ${index + 1} multiple answers require at least one correct value.`);
      if (group && (partType !== "input" || group.some(({ value }) => !value) || Object.values(partCorrect).some(value => typeof value === "object")))
        throw new Error(`Question ${questionNo} input part ${index + 1} needs a value for each label.`);
      if (partType === "input" && !group && typeof partCorrect !== "string" && typeof partCorrect !== "number")
        throw new Error(`Question ${questionNo} input part ${index + 1} correct answer is invalid.`);
      if (part.inputType !== undefined && !QUIZ_INPUT_TYPES.includes(part.inputType as QuizInputType))
        throw new Error(`Question ${questionNo} input part ${index + 1} inputType is invalid.`);
      if (part.orderRequired !== undefined && (partType !== "multiple_answer" || typeof part.orderRequired !== "boolean"))
        throw new Error(`Question ${questionNo} input part ${index + 1} orderRequired is invalid.`);
      if (part.separator !== undefined && (partType !== "multiple_answer" || typeof part.separator !== "string"))
        throw new Error(`Question ${questionNo} input part ${index + 1} separator is invalid.`);
      if (part.unit !== undefined && typeof part.unit !== "string")
        throw new Error(`Question ${questionNo} input part ${index + 1} unit is invalid.`);
      if (part.solutionRequired !== undefined && typeof part.solutionRequired !== "boolean")
        throw new Error(`Question ${questionNo} input part ${index + 1} solutionRequired is invalid.`);
      return {
        ...(typeof part.question_en === "string" ? { question_en: part.question_en } : {}),
        ...(typeof part.question_vn === "string" && part.question_vn ? { question_vn: part.question_vn } : {}),
        ...(partType === "multiple_answer" ? { type: "multiple_answer" as const } : {}),
        correct: Array.isArray(partCorrect) ? [...partCorrect]
          : group ? Object.fromEntries(Object.entries(partCorrect).map(([label, value]) => [label, String(value)])) : String(partCorrect),
        ...(typeof part.inputType === "string" ? { inputType: part.inputType as QuizInputType } : {}),
        ...(partType === "multiple_answer" && part.orderRequired === true ? { orderRequired: true } : {}),
        ...(partType === "multiple_answer" && typeof part.separator === "string" && part.separator ? { separator: part.separator } : {}),
        ...(typeof part.unit === "string" && part.unit ? { unit: part.unit } : {}),
        ...inputPresentation(part, partCorrect, `Question ${questionNo} input part ${index + 1}`),
        ...(part.solutionRequired === true ? { solutionRequired: true } : {}),
      };
    });
  }
  if (answer.anyOrder !== undefined) {
    if (answer.type !== "multiple_input" || typeof answer.anyOrder !== "boolean")
      throw new Error(`Question ${questionNo} answer.anyOrder is invalid.`);
    if (answer.anyOrder) result.answer.anyOrder = true;
  }
  if (answer.verify !== undefined) {
    const verify = plainRecord(answer.verify, `Question ${questionNo} answer.verify`);
    if (!["multiple_answer", "multiple_input"].includes(String(answer.type)) || verify.$type !== "function" || typeof verify.source !== "string" || !verify.source.trim())
      throw new Error(`Question ${questionNo} answer.verify is invalid.`);
    result.answer.verify = { $type: "function", source: verify.source };
  }
  if (typeof answer.unit === "string") result.answer.unit = answer.unit;
  Object.assign(result.answer, inputPresentation(answer, correct, `Question ${questionNo} answer`));
  if (typeof answer.otherChoiceKey === "string")
    result.answer.otherChoiceKey = answer.otherChoiceKey;
  if (typeof answer.fixed === "boolean") result.answer.fixed = answer.fixed;
  if (record.advancedDynamic !== undefined) {
    const dynamic = plainRecord(
      record.advancedDynamic,
      `Question ${questionNo} advancedDynamic`,
    );
    const keys = [
      "paramsGeneratorTs",
      "questionGeneratorTs",
      "originParamsTs",
      "explanationGeneratorTs",
    ] as const;
    for (const key of keys)
      if (typeof dynamic[key] !== "string")
        throw new Error(
          `Question ${questionNo} advancedDynamic.${key} is required.`,
        );
    result.dynamic = {
      paramsGeneratorTs: dynamic.paramsGeneratorTs as string,
      questionGeneratorTs: dynamic.questionGeneratorTs as string,
      originParamsTs: dynamic.originParamsTs as string,
      explanationGeneratorTs: dynamic.explanationGeneratorTs as string,
    };
  }
  return result;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

export function canonicalQuestionJson(questions: PublishedQuestion[]): string {
  return JSON.stringify(
    canonicalize(
      [...questions].sort(
        (left, right) => left.question_no - right.question_no,
      ),
    ),
  );
}

export function hashPublishedQuestions(questions: PublishedQuestion[]): string {
  return createHash("sha256")
    .update(canonicalQuestionJson(questions))
    .digest("hex");
}
