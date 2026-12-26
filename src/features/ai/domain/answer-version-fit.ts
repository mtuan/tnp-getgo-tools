import { isOrderAnswer, type IQuizInputOption } from "@tnp/getgo-logics/domain"
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js"
import { sameValue, type AnswerCheck, type AnswerVersionView } from "./answer-checks.js"

type Answer = Record<string, unknown>
type Choices = Record<string, unknown>

export const answerChoices = (answer: Answer): Choices | undefined =>
  answer.choices && typeof answer.choices === "object" && !Array.isArray(answer.choices) ? answer.choices as Choices : undefined

/** Why a version can't be used, for errors; the compare page shows its own text for each reason. */
export const versionBlockedMessages: Record<NonNullable<AnswerVersionView["blocked"]>, string> = {
  type: "The question changed between choices and a typed answer after this check, so this version can't be used.",
  option: "The question no longer has the option this version picks, so it can't be used.",
  values: "This version's answer does not fit the question's answer as it is now, so it can't be used.",
}

function sameOption(was: unknown, now: unknown) {
  const [left, right] = [String(was ?? "").trim(), String(now ?? "").trim()]
  if (left === right) return true
  const pictures = [left, right].filter(text => text.includes("asset:")).length
  return pictures === 2 ? imageAssetPath(left) === imageAssetPath(right) : pictures === 0 && sameValue(left, right)
}

/**
 * Whether a version still fits a question that may have changed since its check. `blocked`: it can't be used. `option`: its
 * letter may mean another option now; `was` is that option at the time, or missing when that is not known.
 */
export function answerVersionFit(answer: Answer, check: Pick<AnswerCheck, "correctChoice" | "correctValue">,
  version: { correct: unknown; previous: boolean }, asked: { outdated: boolean; choices?: Choices }): Pick<AnswerVersionView, "blocked" | "option"> {
  const now = answerChoices(answer)
  if (asked.outdated && Boolean(now) !== Boolean(asked.choices ?? check.correctChoice.trim())) return { blocked: "type" }
  if (!now) {
    if (isOrderAnswer(answer)) {
      const items = (answer.options as IQuizInputOption[]).map(option => option.value)
      return Array.isArray(version.correct) && version.correct.every(value => items.includes(String(value))) ? {} : { blocked: "values" }
    }
    const parts = (value: unknown) => Array.isArray(value) ? value.length : undefined
    return version.previous && parts(version.correct) !== parts(answer.correct) ? { blocked: "values" } : {}
  }
  const keys = (Array.isArray(version.correct) ? version.correct : [version.correct]).map(String)
  if (!keys.length || !keys.every(key => Object.hasOwn(now, key))) return { blocked: "option" }
  if (!asked.outdated) return {}
  for (const key of keys) {
    // Without the options of that time, a check still has the value of the one it picked.
    const value = !version.previous && keys.length === 1 && check.correctValue.trim() !== key ? check.correctValue.trim() : ""
    const was = asked.choices ? String(asked.choices[key] ?? "") : value
    if (!was || !sameOption(was, now[key])) return { option: { key, now: String(now[key]), ...(was ? { was } : {}) } }
  }
  return {}
}
