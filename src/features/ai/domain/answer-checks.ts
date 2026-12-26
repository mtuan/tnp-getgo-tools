import { answerContradiction, type AnswerContradiction } from "./answer-contradiction.js"
import { sameAnswer } from "./answer-agreement.js"
import { improperFractions, sameNumberList } from "./answer-number-lists.js"

/**
 * `agrees`: the same answer on a reviewed question, only kept. `applied`: the same answer, and the question got this
 * check's explanation. `updated`: like `applied`, but it confirms nothing, because the AI has a doubt or only repeats its
 * own replacement, and no person has reviewed the answer. `replaced`: another answer, and the question got it.
 * `suggested`: another answer the AI has a doubt about, on a reviewed question, only kept for a person to decide.
 * `contradicted`: the explanation reaches another answer than the one given with it, so the result is only kept.
 * `kept`: the question was edited meanwhile, so nothing was applied.
 */
export type AnswerCheckOutcome = "agrees" | "applied" | "updated" | "replaced" | "suggested" | "contradicted" | "kept" | "unsolved"

/** Outcomes of checks saved under earlier rules. None of them changed the answer or explanation. */
export type EarlierAnswerCheckOutcome = "held" | "unsure" | "unconfirmed"

export interface AnswerVersion { correct: unknown; explanation: { en: string; vi: string } }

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
 * `revision`: changes with the question, so a version is only applied to the question the person saw. */
export interface AnswerCheckEntry { questionId: string; needsReview: boolean; suggestion: boolean; revision: string; versions: AnswerVersionView[] }

type Answer = Record<string, unknown>

const visibleAnswerFields = ["type", "inputType", "choices", "unit", "orderRequired", "separator"]

/** The answer field as the learner sees it. An allow-list, because `correct` and `verify` both give the answer away. */
export function blindAnswer(answer: Answer): Answer {
  return {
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

/** Whether a check reached the saved answer. Only the values count, not their format (1/2 and 0.5, "21 cm" and 21). */
export function checkAgrees(answer: Answer, check: Pick<AnswerCheck, "correctChoice" | "correctValue">) {
  const { correct } = answer
  if (correct === undefined || correct === null || correct === "") return false
  if (Array.isArray(correct)) {
    const parts = answerParts(answer, check.correctChoice || check.correctValue)
    const saved = correct.map(String)
    if (parts.length !== saved.length) return false
    if (answer.orderRequired === true) return saved.every((value, index) => sameValue(value, parts[index]))
    const left = [...parts]
    return saved.every(value => {
      const index = left.findIndex(part => sameValue(value, part))
      if (index < 0) return false
      left.splice(index, 1)
      return true
    })
  }
  if (answer.choices && typeof answer.choices === "object")
    return check.correctChoice.trim().toLowerCase() === String(correct).trim().toLowerCase()
  return sameValue(check.correctValue, String(correct)) || sameNumberList(check.correctValue, String(correct))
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
export function answerLabel(correct: unknown) {
  if (correct === undefined || correct === null) return ""
  return Array.isArray(correct) ? correct.map(String).join(", ") : String(correct)
}
