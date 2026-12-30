import { answerChoices, answerVersionFit, versionBlockedMessages } from "../domain/answer-version-fit.js"
import { answerContradiction } from "../domain/answer-contradiction.js"
import { acceptedAnswers, isItemAnswer } from "@tnp/getgo-logics/domain"
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import { currentQuizBuilderApiVersion, type ContestQuizQuestionRecord, type QuizQuestionRecord, type StaticQuestionAnswerResult } from "../../../shared/domain/models.js"
import { applyAiAnswer } from "../../quiz-editor/domain/apply-ai-answer.js"
import { orderValuesFromText } from "../../quiz-editor/domain/order-answer-text.js"
import { resetDynamicCode } from "../../quiz-editor/domain/dynamic-starter.js"
import { questionHasDynamicParams } from "../../quiz-editor/domain/question-dynamics.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import { hashContentV2, type CompetitionQuestionV2, type ContentV2Question } from "../../topics/domain/content-v2.js"
import { staticReviewSnapshot } from "../../topics/domain/static-review-history.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { contentQuizDirectory, loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import {
  answerLabel, answerParts, blindAnswer, checkAgrees, labelledValues,
  type AnswerCheck, type AnswerCheckEntry, type AnswerCheckFile, type AnswerCheckOutcome, type AnswerCheckProblem, type AnswerVersion, type AnswerVersionView,
} from "../domain/answer-checks.js"
import { questionRecord, quizQuestions, type AnswerVerificationTarget } from "./answer-verification-jobs.js"
import { compileDynamicQuestion } from "./dynamic-question-compiler.js"
import { withJobPanelNote } from "./question-panel-note.js"
import { loadAiSharedContext, type AiSharedContext } from "./question-shared-context.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"

/**
 * Checks live beside a quiz's questions, one file per question (`answer-checks/q3.json`), so every run's output is kept
 * and travels with the quiz repository.
 */
export const answerChecksFolder = "answer-checks"
export type AnswerCheckTarget = Pick<AnswerVerificationTarget, "topicId" | "quizId">

const checksFile = (root: string, target: AnswerCheckTarget, questionId: string) =>
  path.join(contentQuizDirectory(root, target.topicId, target.quizId), answerChecksFolder, `${questionId}.json`)

/**
 * Static questions with one saved answer. A context passage or a linked question (`src`) has none of its own, and a
 * question graded by its own `verify` code accepts several answers, so a different one is not a disagreement.
 */
export function isAnswerCheckable(question: ContentV2Question): question is CompetitionQuestionV2 {
  return question.type === "competition-question" && !question.src && question.kind !== "context"
    && Boolean(question.answer && typeof question.answer === "object" && !Array.isArray(question.answer)) && !question.answer.verify
}

/** The question as it is sent to be solved: wording, images, choices and unit, without anything that gives the answer. */
export function blindQuestion(question: CompetitionQuestionV2): QuizQuestionRecord {
  const { question_no, category, text_en, text_vn, image_datas } = questionRecord(question)
  return { question_no, category, text_en, text_vn, image_datas, answer: blindAnswer(question.answer) } as QuizQuestionRecord
}

export function answerCheckContentHash(question: CompetitionQuestionV2, sharedContext?: AiSharedContext) {
  return hashContentV2({
    text: question.text, assets: question.assets, answer: blindAnswer(question.answer),
    ...(sharedContext ? { context: { en: sharedContext.text_en, vi: sharedContext.text_vn ?? "", images: sharedContext.images } } : {}),
  })
}

/** Reads a question's checks. A missing file is an unchecked question; an unreadable one is an error, never overwritten. */
async function readAnswerChecks(root: string, target: AnswerCheckTarget, questionId: string): Promise<AnswerCheck[]> {
  const file = checksFile(root, target, questionId)
  const text = await fs.readFile(file, "utf8").catch((cause: NodeJS.ErrnoException) => {
    if (cause.code === "ENOENT") return undefined
    throw cause
  })
  if (text === undefined) return []
  const stored = JSON.parse(text) as AnswerCheckFile
  if (stored.schemaVersion !== 1 || !Array.isArray(stored.checks)) throw new Error(`Unsupported answer check file: ${file}`)
  return stored.checks
}

async function writeAnswerChecks(root: string, target: AnswerCheckTarget, questionId: string, checks: AnswerCheck[]) {
  const file = checksFile(root, target, questionId)
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  await fs.writeFile(temporary, `${JSON.stringify({ schemaVersion: 1, questionId, checks } satisfies AnswerCheckFile, null, 2)}\n`, "utf8")
  await fs.rename(temporary, file)
}

/** A question with its shared context, content hash and checks. Call inside `withGroupedContentV3`. */
export async function loadCheckedQuestion(root: string, target: AnswerCheckTarget, question: CompetitionQuestionV2) {
  const [sharedContext, checks] = await Promise.all([
    loadAiSharedContext(contentQuizDirectory(root, target.topicId, target.quizId), question),
    readAnswerChecks(root, target, question.id),
  ])
  return { question, sharedContext, checks, contentHash: answerCheckContentHash(question, sharedContext) }
}

export type CheckedQuestion = Awaited<ReturnType<typeof loadCheckedQuestion>>

const acceptedOf = (answer: Record<string, unknown>): Pick<AnswerVersion, "accepted"> => {
  const accepted = acceptedAnswers(answer)
  return accepted ? { accepted } : {}
}

const currentVersion = (question: CompetitionQuestionV2): AnswerVersion => ({
  correct: question.answer.correct,
  ...acceptedOf(question.answer),
  explanation: { en: question.explanation?.en ?? "", vi: question.explanation?.vi ?? "" },
})

const isStaticReviewed = (question: CompetitionQuestionV2) => question.reviewStages?.static ?? question.status === "reviewed"

/** The question with another answer and explanations. */
function questionWithVersion(question: CompetitionQuestionV2, version: AnswerVersion): CompetitionQuestionV2 {
  const inputs = question.answer.inputs as Array<Record<string, unknown>> | undefined
  const values = Array.isArray(version.correct) && inputs?.length === version.correct.length ? version.correct : undefined
  const { accepted: _accepted, ...answer } = question.answer as Record<string, unknown>
  return {
    ...question,
    // Each of several inputs also holds its own value.
    answer: { ...answer, correct: version.correct, ...(version.accepted ? { accepted: version.accepted } : {}), ...(inputs && values ? { inputs: inputs.map((input, index) => ({ ...input, correct: values[index] })) } : {}) } as CompetitionQuestionV2["answer"],
    explanation: { ...question.explanation, ...version.explanation } as CompetitionQuestionV2["explanation"],
  }
}

/** A solution as the question would store it. An answer that already agrees keeps its saved format. */
function solvedVersion(question: CompetitionQuestionV2, solution: Pick<AnswerCheck, "correctChoice" | "correctValue" | "explanation" | "model">): AnswerVersion {
  const { correctChoice, correctValue, model } = solution
  const { correct } = question.answer
  const explanation = { en: solution.explanation.en, vi: solution.explanation.vi }
  if (checkAgrees(question.answer, solution)) return { correct, ...acceptedOf(question.answer), explanation }
  if (isItemAnswer(question.answer)) {
    const values = orderValuesFromText(question.answer, correctChoice || correctValue)
    if (!values) throw new Error(`AI returned “${correctChoice || correctValue}”, which is not made of the question's items.`)
    return { correct: values, explanation }
  }
  if (Array.isArray(correct)) {
    const parts = answerParts(question.answer, correctChoice || correctValue)
    if (correct.some(value => value && typeof value === "object")) throw new Error("AI can't fill in this kind of answer.")
    if (parts.length !== correct.length) throw new Error(`The question needs ${correct.length} values, but AI returned ${parts.length}.`)
    const numeric = correct.every(value => typeof value === "number")
    if (numeric && !parts.every(part => Number.isFinite(Number(part)))) throw new Error("AI returned values that are not numbers.")
    return { correct: numeric ? parts.map(Number) : parts, explanation }
  }
  if (correct && typeof correct === "object") {
    const values = labelledValues(correct, correctValue)
    if (!values) throw new Error(`AI returned “${correctValue}”, which does not fit the question's inputs.`)
    return { correct: values, explanation }
  }
  const applied = applyAiAnswer(questionRecord(question) as ContestQuizQuestionRecord, { correctChoice, correctValue, explanation, model })
  const answer = applied.answer as Record<string, unknown>
  return { correct: answer.correct, ...acceptedOf(answer), explanation }
}

/** Saves the question back to unreviewed. */
async function saveUnreviewed(root: string, target: AnswerCheckTarget, question: CompetitionQuestionV2) {
  const next: CompetitionQuestionV2 = {
    ...question,
    status: question.status === "reviewed" ? "pending" : question.status,
    reviewStages: { static: false, dynamic: false },
  }
  const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
  return await saveContentV2Question(root, topic, quiz, next) as CompetitionQuestionV2
}

/** Whether the dynamic version has parameters. Origin values count too, so code that can't be read is never reset. */
function isTrulyDynamic({ dynamic }: CompetitionQuestionV2) {
  return Boolean(dynamic) && (questionHasDynamicParams(dynamic) || /[\w$]/.test(dynamic!.originParamsTs.replace(/\breturn\b/g, "")))
}

/** Rebuilds a dynamic version without parameters from the static question, so it can't keep an old answer. */
async function withFixedDynamicReset(question: CompetitionQuestionV2): Promise<CompetitionQuestionV2> {
  if (!question.dynamic || isTrulyDynamic(question)) return question
  const record = questionRecord(question) as ContestQuizQuestionRecord
  const code = await resetDynamicCode(record)
  const compiledJs = await compileDynamicQuestion({ ...record, authoringMode: "advanced-dynamic", advancedDynamic: code } as ContestQuizQuestionRecord)
  const { dynamicValidation: _validation, ...rest } = question
  return { ...rest, dynamic: { ...code, compiledJs, quizBuilderApiVersion: currentQuizBuilderApiVersion } }
}

/** The question with a solution's answer and explanations. */
function questionWithSolution(question: CompetitionQuestionV2, result: StaticQuestionAnswerResult): CompetitionQuestionV2 {
  const { explanation, ...answer } = solvedVersion(question, result)
  // An explanation the AI left out keeps the saved one.
  const saved = currentVersion(question).explanation
  return questionWithVersion(question, { ...answer,
    explanation: { en: explanation.en?.trim() ? explanation.en : saved.en, vi: explanation.vi?.trim() ? explanation.vi : saved.vi } })
}

/** Both versions a question has are reviewed; without a dynamic version, only static counts. */
const isFullyReviewed = (question: CompetitionQuestionV2) => isStaticReviewed(question)
  && (!question.dynamic || (question.reviewStages?.dynamic ?? question.status === "reviewed"))

/** Why the question that was solved can't take a solution. `refused`: the solver itself found it incomplete or inconsistent. */
function solutionProblem(question: CompetitionQuestionV2, result: StaticQuestionAnswerResult, refused: boolean): AnswerCheckProblem | undefined {
  if (!result.correctChoice.trim() && !result.correctValue.trim()) return "answer"
  if (refused) return result.explanation.en?.trim() && result.explanation.vi?.trim() ? "explanation" : "incomplete"
  try { solvedVersion(question, result) } catch { return answerChoices(question.answer) ? "option" : "values" }
}

function checkOutcome(question: CompetitionQuestionV2, unchanged: boolean, contentHash: string, checks: readonly AnswerCheck[], result: StaticQuestionAnswerResult, problem?: AnswerCheckProblem): AnswerCheckOutcome {
  if (result.verdict === "needs_review") return "unsolved"
  if (problem) return "unusable"
  if (answerContradiction(question.answer, result)) return "contradicted"
  const same = checkAgrees(question.answer, result)
  if (same && isFullyReviewed(question)) return "agrees"
  if (!unchanged) return "kept"
  // Only a certain answer replaces a reviewed one.
  if (!same) return result.doubt?.trim() && isFullyReviewed(question) ? "suggested" : "replaced"
  // Agreeing with an unreviewed answer that came from a check only repeats the AI's own work.
  const ownAnswer = checks.some(check => check.contentHash === contentHash && ["replaced", "suggested"].includes(check.outcome) && checkAgrees(question.answer, check))
  return !isStaticReviewed(question) && (result.doubt || ownAnswer) ? "updated" : "applied"
}

/** The outcomes that gave the question the check's answer or explanation. */
const appliedOutcomes: readonly AnswerCheck["outcome"][] = ["replaced", "applied", "updated"]
/** The outcomes of a check whose answer was not the question's. The answers are still compared, as older checks were stricter about format. */
const differentOutcomes: readonly AnswerCheck["outcome"][] = ["replaced", "suggested", "held", "unsure"]
const doubtNotePrefix = "Check answers:"

/**
 * Keeps a run's solution and acts on it. On a fully reviewed question, the same answer changes nothing, and another answer
 * with a doubt is only kept as a suggestion. A solution whose explanation reaches another answer than its own, or that the
 * question can't take, is only kept, on any question. Any other solution
 * gives the question its answer and explanations and sends static and dynamic back to unreviewed; saving records the old
 * version in the static review history, where a person compares the two and can undo. A dynamic version without
 * parameters is rebuilt from static; one with parameters keeps its content. A doubt is shown in the static panel's note.
 */
export function saveAnswerCheck(root: string, target: AnswerCheckTarget, solved: CheckedQuestion, jobId: string, result: StaticQuestionAnswerResult, refused = false) {
  const questionId = solved.question.id
  return withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!isAnswerCheckable(latest)) return
    const { checks, contentHash } = await loadCheckedQuestion(root, target, latest)
    // An edit made while the question was being solved is never overwritten; the next run checks the edited version.
    const unchanged = contentHash === solved.contentHash
      && contentValuesEqual(staticReviewSnapshot(solved.question), staticReviewSnapshot(latest))
      && contentValuesEqual(solved.question.dynamic, latest.dynamic)
    const problem = result.verdict === "needs_review" ? undefined : solutionProblem(solved.question, result, refused)
    const outcome = checkOutcome(latest, unchanged, contentHash, checks, result, problem)
    if (appliedOutcomes.includes(outcome)) {
      const next = await withFixedDynamicReset(questionWithSolution(latest, result))
      const doubt = result.doubt?.replace(/\s+/g, " ").trim()
      await saveUnreviewed(root, target, { ...next, ...withJobPanelNote(latest, "static", doubtNotePrefix, doubt) })
    }
    const contradiction = outcome === "contradicted" ? answerContradiction(latest.answer, result) : undefined
    await writeAnswerChecks(root, target, questionId, [...checks, {
      id: randomUUID(), jobId, checkedAt: new Date().toISOString(), model: result.model, contentHash: solved.contentHash, outcome,
      previous: currentVersion(latest),
      correctChoice: result.correctChoice, correctValue: result.correctValue, explanation: result.explanation,
      ...(answerChoices(solved.question.answer) ? { choices: answerChoices(solved.question.answer) } : {}),
      ...(result.aiResponse ? { note: result.aiResponse } : {}),
      ...(result.doubt ? { doubt: result.doubt } : {}),
      ...(contradiction ? { contradiction } : {}),
      ...(problem ? { problem } : {}),
    }])
  }))
}

const sameVersion = (left: AnswerVersion, right: AnswerVersion) => contentValuesEqual(left, right)

const questionRevision = ({ question, contentHash }: CheckedQuestion) => hashContentV2({ contentHash, current: currentVersion(question) })

/** The options a check chose from: saved with it, or found in the static review history by its content hash. */
function checkedChoices({ question, sharedContext, contentHash }: CheckedQuestion, check: AnswerCheck) {
  if (check.choices) return check.choices
  if (check.contentHash === contentHash) return answerChoices(question.answer)
  const asked = question.staticReviewHistory?.flatMap(entry => [entry.before, entry.after])
    .find(snapshot => answerCheckContentHash({ ...question, ...snapshot }, sharedContext) === check.contentHash)
  return asked && answerChoices(asked.answer)
}

/** One version of a check as the question would store it, or why the question can't take it. */
function checkVersion(loaded: CheckedQuestion, check: AnswerCheck, previous: boolean) {
  const { question } = loaded
  const outdated = check.contentHash !== loaded.contentHash
  const choices = checkedChoices(loaded, check)
  const key = check.correctChoice.trim()
  // Read with the options of that time: under changed options, a sound explanation can look like a contradiction.
  const asked = !outdated ? question.answer : { ...question.answer, choices: choices ?? (key ? { [key]: check.correctValue } : undefined) }
  const contradiction = previous || check.outcome === "unsolved" || check.outcome === "unusable" ? undefined : check.contradiction ?? answerContradiction(asked, check)
  let version: AnswerVersion | undefined
  try { version = previous ? check.previous : solvedVersion(question, check) } catch { /* It does not fit; the reason is found below. */ }
  const fit = answerVersionFit(question.answer, check, { correct: version ? version.correct : key, previous }, { outdated, choices })
  const blocked = fit.blocked ?? (version ? undefined : "values" as const)
  return { outdated, contradiction, blocked, option: fit.option, version: blocked ? undefined : version }
}

function answerCheckEntry(loaded: CheckedQuestion): AnswerCheckEntry {
  const { question, checks, contentHash } = loaded
  const current = currentVersion(question)
  const versions = checks.flatMap((check, index): AnswerVersionView[] => {
    const solved = check.outcome !== "unsolved"
    const shared = (previous: boolean) => {
      const { outdated, contradiction, blocked, option, version } = checkVersion(loaded, check, previous)
      const usable = previous || (solved && !contradiction && check.outcome !== "unusable")
      return { number: index + 1, checkedAt: check.checkedAt, outdated, ...(contradiction ? { contradiction } : {}),
        ...(usable && blocked ? { blocked } : {}), ...(usable && option ? { option } : {}),
        applicable: Boolean(usable && version && !sameVersion(version, current)) }
    }
    return [{
      ...shared(false), id: check.id, kind: "check", outcome: check.outcome, model: check.model, answer: solved ? check.correctChoice.trim() || check.correctValue.trim() : "",
      explanation: check.explanation, ...(check.note ? { note: check.note } : {}), ...(check.doubt ? { doubt: check.doubt } : {}), ...(check.problem ? { problem: check.problem } : {}),
      agrees: solved && checkAgrees(question.answer, check),
    }, ...(appliedOutcomes.includes(check.outcome) ? [{
      ...shared(true), id: `${check.id}-previous`, kind: "previous" as const, answer: answerLabel(check.previous.accepted?.join(" or ") ?? check.previous.correct),
      explanation: check.previous.explanation, agrees: contentValuesEqual([check.previous.correct, check.previous.accepted], [current.correct, current.accepted]),
    }] : [])]
  })
  const newest = checks.filter(check => check.contentHash === contentHash && !["unsolved", "contradicted", "unusable"].includes(check.outcome)).at(-1)
  const answered = checks.filter(check => !["unsolved", "contradicted", "unusable", "kept"].includes(check.outcome)).at(-1)
  return {
    questionId: question.id,
    revision: questionRevision(loaded),
    changedAnswer: Boolean(answered && differentOutcomes.includes(answered.outcome)
      && !checkAgrees({ ...question.answer, ...(answered.choices ? { choices: answered.choices } : {}), correct: answered.previous.correct, accepted: answered.previous.accepted }, answered)),
    suggestion: newest?.outcome === "suggested" && !checkAgrees(question.answer, newest),
    needsReview: !isStaticReviewed(question)
      && checks.some(check => [...appliedOutcomes, "suggested", "held", "unsure"].includes(check.outcome) && check.contentHash === contentHash),
    versions: [{ id: "current", kind: "current", number: 0, answer: answerLabel(current.accepted?.join(" or ") ?? current.correct), explanation: current.explanation,
      agrees: true, applicable: false, outdated: false }, ...versions],
  }
}

/** Every checked question of a quiz with all its versions, for the compare page. */
export function loadQuizAnswerChecks(root: string, target: AnswerCheckTarget): Promise<AnswerCheckEntry[]> {
  return withGroupedContentV3(root, async () => {
    const questions = (await quizQuestions(root, { ...target, title: "" })).filter(isAnswerCheckable)
    const loaded = await Promise.all(questions.map(question => loadCheckedQuestion(root, target, question)))
    return loaded.filter(item => item.checks.length).map(answerCheckEntry)
  })
}

/**
 * Gives the question the answer and explanations of the version a person picked, and sends it back to review. A dynamic
 * version without parameters is rebuilt from it; one with parameters stays as it is. A version of an older question can be
 * used while it still fits, but `revision` must be the one of the entry the person saw.
 */
export function applyAnswerVersion(root: string, target: AnswerCheckTarget, questionId: string, versionId: string, revision: string): Promise<AnswerCheckEntry> {
  return withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const question = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!isAnswerCheckable(question)) throw new Error("This question has no answer to compare.")
    const loaded = await loadCheckedQuestion(root, target, question)
    const check = loaded.checks.find(item => item.id === versionId || `${item.id}-previous` === versionId)
    if (!check || (check.id === versionId && check.outcome === "unsolved")) throw new Error("This version was not found.")
    if (check.id === versionId && check.outcome === "unusable") throw new Error("This result can't be used.")
    if (questionRevision(loaded) !== revision) throw new Error("The question changed while this page was open. Check the newest version and try again.")
    const { contradiction, blocked, version } = checkVersion(loaded, check, check.id !== versionId)
    if (contradiction) throw new Error("This version's explanation reaches another answer, so it can't be used.")
    if (!version) throw new Error(versionBlockedMessages[blocked ?? "values"])
    const saved = await saveUnreviewed(root, target, await withFixedDynamicReset(questionWithVersion(question, version)))
    return answerCheckEntry(await loadCheckedQuestion(root, target, saved))
  }))
}
