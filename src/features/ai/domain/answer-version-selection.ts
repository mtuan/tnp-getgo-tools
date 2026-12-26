import type { AnswerCheckEntry, AnswerVersionView } from "./answer-checks.js"

/**
 * A version the compare page can show. `inUse`: the question has this explanation and an equal answer now. Its `answer`
 * is then the saved one, because an equal answer keeps its saved wording; `written` is the AI's own when it differs.
 */
export interface AnswerVersionChoice extends AnswerVersionView { inUse: boolean; written?: string }

const sameWording = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase()

const sameExplanation = (left: AnswerVersionView, right: AnswerVersionView) =>
  left.explanation.en === right.explanation.en && left.explanation.vi === right.explanation.vi

/**
 * The versions to choose from, newest first. The question's current version is listed on its own only when no check
 * holds it, such as after a person edited the answer. A replaced version that is an earlier check's is listed once.
 */
export function answerVersionChoices({ versions }: AnswerCheckEntry): AnswerVersionChoice[] {
  const current = versions.find(version => version.kind === "current")
  const saved = versions.filter(version => version.kind !== "current" && !(version.kind === "previous"
    && versions.some(other => other.kind === "check" && other.number < version.number && other.outdated === version.outdated
      && other.answer === version.answer && sameExplanation(other, version))))
    .sort((left, right) => right.number - left.number || (left.kind === "check" ? -1 : 1))
  // Only the newest version that matches is the one in use.
  const inUse = current && saved.find(version => version.agrees && sameExplanation(version, current))
  const choices = saved.map((version): AnswerVersionChoice => version !== inUse ? { ...version, inUse: false }
    : { ...version, inUse: true, answer: current!.answer, ...(sameWording(version.answer, current!.answer) ? {} : { written: version.answer }) })
  return current && !inUse ? [{ ...current, inUse: true }, ...choices] : choices
}

/**
 * The two versions to compare. By default the newest check, beside the version it replaced, else the version in use,
 * else the next newest one. A picked version that is gone falls back to the default.
 */
export function comparedVersions(choices: readonly AnswerVersionChoice[], picked: { previous?: string; latest?: string } = {}) {
  const find = (id?: string) => choices.find(choice => choice.id === id)
  const newest = choices.find(choice => choice.kind === "check")
  const latest = find(picked.latest) ?? newest
  const others = choices.filter(choice => choice.id !== latest?.id)
  const previous = others.find(choice => choice.id === picked.previous)
    ?? others.find(choice => choice.id === `${newest?.id}-previous`)
    ?? others.find(choice => choice.inUse) ?? others[0]
  return { previous, latest }
}
