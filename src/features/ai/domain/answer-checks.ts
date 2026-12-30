import { acceptedAnswers, answerText, groupedAnswers, isItemAnswer, isPickAnswer, labelledAnswers } from "@tnp/getgo-logics/domain"
import { orderItemKeys, orderValuesFromText, pickedInOrder } from "../../quiz-editor/domain/order-answer-text.js"
import { answerContradiction, type AnswerContradiction } from "./answer-contradiction.js"
import { sameAnswer } from "./answer-agreement.js"
import { sameSolutions, sameSums } from "./answer-equivalence.js"
import { improperFractions, sameNumberList } from "./answer-number-lists.js"

/**
 * `agrees`: the same answer on a reviewed question, only kept. `applied`: the same answer, and the question got this
 * check's explanation. `updated`: like `applied`, but it confirms nothing, because the AI has a doubt or only repeats its
 * own replacement, and no person has reviewed the answer. `replaced`: another answer, and the question got it.
 * `suggested`: another answer the AI has a doubt about, on a reviewed question, only kept for a person to decide.
 * `contradicted`: the explanation reaches another answer than the one given with it, so the result is only kept.
 * `unusable`: nothing the question can store, or an incomplete solution; only kept, with its `problem`.
 * `kept`: the question was edited meanwhile, so nothing was applied.
 */
export type AnswerCheckOutcome = "agrees" | "applied" | "updated" | "replaced" | "suggested" | "contradicted" | "unusable" | "kept" | "unsolved"

/** Why a solution can't be used: no answer, an option the question doesn't have, values that don't fit it, an explanation
 * that does not reach the answer, or a missing explanation. */
export type AnswerCheckProblem = "answer" | "option" | "values" | "explanation" | "incomplete"

/** Outcomes of checks saved under earlier rules. None of them changed the answer or explanation. */
export type EarlierAnswerCheckOutcome = "held" | "unsure" | "unconfirmed"

/** `accepted`: all right values when any one of several is right (see acceptedAnswers). */
export interface AnswerVersion { correct: unknown; accepted?: string[]; explanation: { en: string; vi: string } }

/** One independent solution of a question, made without seeing its saved answer or explanation. */
export interface AnswerCheck {
  id: string
  jobId: string
  checkedAt: string
  /** The AI that solved it, as its provider names it (`claude-code-cli`, `codex-cli`). */
  model: string
  /** Hash of the question content that was solved; a check of older content no longer counts. */
  contentHash: string
  outcome: AnswerCheckOutcome | EarlierAnswerCheckOutcome
  /** What the question had when the check ran; for a replaced question, the version to go back to. */
  previous: AnswerVersion
  correctChoice: string
  correctValue: string
  /** The options the AI chose from, to tell later whether a letter still means the same. Older checks have none. */
  choices?: Record<string, unknown>
  explanation: { en: string; vi: string }
  note?: string
  /** What could make this answer different, in the AI's words. */
  doubt?: string
  /** Set when the explanation ends on another answer than the one given with it. */
  contradiction?: AnswerContradiction
  /** Set when the outcome is `unusable`. */
  problem?: AnswerCheckProblem
}

export interface AnswerCheckFile { schemaVersion: 1; questionId: string; checks: AnswerCheck[] }

/** A version of a question's answer and explanations on the compare page. */
export interface AnswerVersionView {
  /** A check's ID, `<check ID>-previous` for the version that check replaced, or "current". */
  id: string
  kind: "current" | "check" | "previous"
  /** For a check: what its run did. */
  outcome?: AnswerCheck["outcome"]
  /** Which check it belongs to, counted from 1; 0 for the current version. */
  number: number
  model?: string
  checkedAt?: string
  answer: string
  explanation: { en: string; vi: string }
  note?: string
  doubt?: string
  contradiction?: AnswerContradiction
  problem?: AnswerCheckProblem
  /** Whether its answer is the current one. */
  agrees: boolean
  /** Whether it can be applied: it is solved, fits the question as it is now, and is not already in use. */
  applicable: boolean
  /** The question changed after this check. */
  outdated: boolean
  /** Why it does not fit the question: another answer type, an option that is gone, or values that do not fit. */
  blocked?: "type" | "option" | "values"
  /** Its letter may mean another option than when it was checked. `was` is missing when that is not known. */
  option?: { key: string; was?: string; now: string }
}

/** `needsReview`: a check changed its answer or explanation, or found another answer, and the question is not reviewed since.
 * `suggestion`: the newest solution is another answer the AI has a doubt about, and the question still has its own.
 * `changedAnswer`: the newest check with a usable answer gave another one than the question had then. It stays after a review.
 * `revision`: changes with the question, so a version is only applied to the question the person saw. */
export interface AnswerCheckEntry { questionId: string; needsReview: boolean; suggestion: boolean; changedAnswer: boolean; revision: string; versions: AnswerVersionView[] }

type Answer = Record<string, unknown>

const visibleAnswerFields = ["type", "inputType", "choices", "unit", "orderRequired", "separator"]

/** The groups of an answer with several labelled groups, such as two pairs of x and y. */
function answerGroups(answer: Answer) {
  const groups = answer.type === "multiple_input" && Array.isArray(answer.inputs) ? answer.inputs.map(part => groupedAnswers((part as Answer).correct)) : []
  return groups.length && groups.every(group => group !== undefined) ? groups : undefined
}

/** The answer field as the learner sees it. An allow-list, because `correct` and `verify` both give the answer away. */
export function blindAnswer(answer: Answer): Answer {
  if (isItemAnswer(answer)) return {
    type: isPickAnswer(answer) ? "pick_all_right_items" : "pick_in_order",
    items: Object.fromEntries(Object.entries(orderItemKeys(answer)).map(([key, { value, text_en, text_vn }]) =>
      [key, text_en && text_vn ? { en: text_en, vi: text_vn } : text_en || text_vn || value])),
    answerFormat: isPickAnswer(answer)
      ? 'The learner picks every right item, in any order. Give correctValue as the keys of all right items, such as "#2, #1". In the explanation, name the items by their text, not their key.'
      : 'The learner picks items in the right order, and some items may not be needed. Give correctValue as the item keys in order, such as "#2, #1". In the explanation, name the items by their text, not their key.',
  }
  const groups = answerGroups(answer)
  const group = groups?.[0]?.map(({ label }) => `${label} …`).join(", ")
  return {
    ...(groups ? { answerFormat: `Give correctValue as ${groups.length} groups: "${groups.map(() => group).join("; ")}".` } : {}),
    ...Object.fromEntries(visibleAnswerFields.filter(key => answer[key] !== undefined).map(key => [key, answer[key]])),
    ...(Array.isArray(answer.correct) ? { answerCount: answer.correct.length } : {}),
  }
}

/** The values of a several-part answer such as "2, 3, 1", in the order given. */
export function answerParts(answer: Answer, value: string): string[] {
  const separator = typeof answer.separator === "string" && answer.separator.trim() ? answer.separator.trim() : ","
  return value.split(separator).map(part => part.trim()).filter(Boolean)
}

function numericValue(text: string) {
  const match = /^(-?\d+(?:\.\d+)?)(?:\/(\d+))?$/.exec(text.replace(/[$\s]/g, "").replace(/−/g, "-")
    .replace(/,(?=\d{3}(?!\d))/g, "").replace(",", "."))
  return match && match[2] !== "0" ? Number(match[1]) / Number(match[2] ?? 1) : undefined
}

export function sameValue(left: string, right: string) {
  const [a, b] = [improperFractions(left).trim(), improperFractions(right).trim()]
  if (!a || !b) return false
  if (sameAnswer(a, b)) return true
  const [first, second] = [numericValue(a), numericValue(b)]
  return first !== undefined && second !== undefined && Math.abs(first - second) < 1e-9
}

/** Whether two answers to one input are the same, also when they only differ in an order that cannot matter. */
const sameInput = (left: string, right: string) => sameValue(left, right) || sameNumberList(left, right)
  || sameSums(left, right, sameValue) || sameSolutions(left, right, sameValue)

/** The values an AI wrote for an answer stored by label, `{ a: "11", b: "12" }`, or undefined when they don't fit its labels. */
export function labelledValues(correct: unknown, written: string): Record<string, unknown> | undefined {
  if (!correct || typeof correct !== "object" || Array.isArray(correct)) return undefined
  const saved = Object.entries(correct as Answer)
  const labelled = labelledAnswers(written)?.map(({ label, value }) => [label.replace(/\s*=$/, ""), value] as const)
  // Plain values are in the order of the labels.
  const values = labelled ? saved.map(([key]) => labelled.find(([label]) => label.toLowerCase() === key.toLowerCase())?.[1])
    : written.split(/\s*;\s*|\s*,\s+/).filter(Boolean)
  if (values.length !== saved.length || (labelled && labelled.length !== saved.length) || values.some(value => !value)) return undefined
  if (saved.some(([, value], index) => typeof value === "number" && !Number.isFinite(Number(values[index])))) return undefined
  return Object.fromEntries(saved.map(([key, value], index) => [key, typeof value === "number" ? Number(values[index]) : values[index]]))
}

/** Whether a check reached the saved answer. Only the values count, not their format (1/2 and 0.5, "21 cm" and 21). */
export function checkAgrees(answer: Answer, check: Pick<AnswerCheck, "correctChoice" | "correctValue">) {
  const { correct } = answer
  if (correct === undefined || correct === null || correct === "") return false
  if (isItemAnswer(answer) && Array.isArray(correct)) {
    const values = orderValuesFromText(answer, check.correctChoice || check.correctValue)
    const saved = correct.map(String)
    return JSON.stringify(values) === JSON.stringify(isPickAnswer(answer) ? pickedInOrder(answer, saved) : saved)
  }
  const groups = answerGroups(answer)
  if (groups) {
    // "x = 6, y = 5 and x = 3, y = 10" or "(6, 5), (3, 10)": only the numbers count, group by group.
    const written = check.correctValue.match(/-?\d+(?:[./]\d+)?/g) ?? []
    const size = groups[0]!.length
    const left = groups.map((_, index) => written.slice(index * size, (index + 1) * size))
    return written.length === size * groups.length && groups.every(group => {
      const index = left.findIndex(values => group.every(({ value }, item) => sameValue(value, values[item]!)))
      if (index < 0 || (answer.anyOrder !== true && index > 0)) return false
      left.splice(index, 1)
      return true
    })
  }
  if (Array.isArray(correct)) {
    const parts = answerParts(answer, check.correctChoice || check.correctValue)
    const saved = correct.map(String)
    if (parts.length !== saved.length) return false
    // Several inputs are marked by position.
    if (answer.orderRequired === true || answer.type === "multiple_input") return saved.every((value, index) => sameInput(value, parts[index]))
    const left = [...parts]
    return saved.every(value => {
      const index = left.findIndex(part => sameInput(value, part))
      if (index < 0) return false
      left.splice(index, 1)
      return true
    })
  }
  if (answer.choices && typeof answer.choices === "object")
    return check.correctChoice.trim().toLowerCase() === String(correct).trim().toLowerCase()
  if (typeof correct === "object") {
    const values = labelledValues(correct, check.correctValue)
    return Boolean(values) && Object.entries(correct).every(([key, value]) => sameInput(String(values![key]), String(value)))
  }
  const accepted = acceptedAnswers(answer)
  if (!accepted) return sameInput(check.correctValue, String(correct))
  // The AI may give one of the right values or all of them, "7 or 11".
  const given = check.correctValue.split(/\s+(?:or|hoặc|and|và)\s+|\s*[,;]\s+/i).filter(value => value.trim())
  return given.length > 0 && given.every(value => accepted.some(right => sameInput(value, right)))
}

/**
 * Whether a run should solve this question. Only a check that confirmed the answer saved at the time, and still matches
 * it, ends the checking: a replaced answer is checked again as it stands after its review. One whose explanation reaches
 * another answer confirms nothing.
 */
export function needsAnswerCheck(answer: Answer, contentHash: string, checks: readonly AnswerCheck[]) {
  return !checks.some(check => check.contentHash === contentHash && (check.outcome === "agrees" || check.outcome === "applied") && checkAgrees(answer, check)
    && !answerContradiction(answer, check))
}

/** An answer as short text: a choice key, a value, or the parts of a several-part answer. */
export function answerLabel(correct: unknown): string {
  if (correct === undefined || correct === null) return ""
  if (Array.isArray(correct)) return correct.map(value => answerLabel(value)).join(", ")
  return typeof correct === "object" ? answerText(correct) : String(correct)
}
