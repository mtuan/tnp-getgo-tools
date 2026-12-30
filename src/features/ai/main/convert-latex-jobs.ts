import type { AiMigrationJob, ContestQuizQuestionRecord, RejectedAiProposal } from "../../../shared/domain/models.js"
import { hideMoneyDollars, moneyDollar, showMoneyDollars } from "../../../shared/domain/money-dollars.js"
import { hasStyledMathSymbols } from "../../../shared/domain/styled-math-symbols.js"
import { isAiCliProviderPreference, type AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js"
import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { isContextQuestion } from "../../topics/domain/shared-context.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import { loadContentV2Question, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from "../../topics/repository/content-v2-repository.js"
import { applyStaticLatexEdits, staticLatexFields } from "../../quiz-editor/domain/static-latex-fields.js"
import { contentValuesEqual } from "../../quiz-editor/domain/question-comparison.js"
import { createJobTask, finishJobTask, startJobTask } from "../../jobs/main/job-task-tracker.js"
import { storedAiQuestionTasks } from "./ai-question-job-report.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import { answerVerificationQuizRoute, questionImagePaths, questionRecord, quizQuestions, waitWhilePaused } from "./answer-verification-jobs.js"
import type { DynamicPreviewValidator } from "./dynamic-preview-validation.js"
import { syncDynamicWithStatic } from "./dynamic-static-sync.js"
import { handOffRejected } from "./rejected-hand-off.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"

/**
 * "Convert LaTeX questions": writes the math and formula pictures in every Static question of the chosen quizzes as LaTeX (the /latex
 * command), then has a dynamic version follow the changed Static question. Every changed question goes back to
 * unreviewed (both stages, since the dynamic version is checked against Static).
 */
export interface ConvertLatexTarget { topicId: string; quizId: string; title: string }
export interface ConvertLatexRequest { title: string; route: string; provider: AiCliProviderPreference; quizzes: ConvertLatexTarget[] }
export interface ConvertLatexCounts { quizzes: number; checked: number; converted: number; unchanged: number; /** Questions with a refused edit, also counted as converted or unchanged. */ refused: number; dynamicUpdated: number; dynamicFailed: number; failed: number }

const idPattern = /^[a-z][a-z0-9_-]*$/

export function parseConvertLatexRequest(value: unknown): ConvertLatexRequest {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {}
  const quizzes = Array.isArray(input.quizzes) ? input.quizzes : []
  if (typeof input.title !== "string" || !input.title.trim() || typeof input.route !== "string"
    || !isAiCliProviderPreference(input.provider) || !quizzes.length
    || !quizzes.every(quiz => quiz && typeof quiz === "object"
      && idPattern.test(String((quiz as Record<string, unknown>).topicId))
      && idPattern.test(String((quiz as Record<string, unknown>).quizId))
      && typeof (quiz as Record<string, unknown>).title === "string"))
    throw new Error("Choose at least one quiz and a provider to convert to LaTeX.")
  const unique = new Map<string, ConvertLatexTarget>()
  for (const quiz of quizzes as ConvertLatexTarget[])
    unique.set(`${quiz.topicId}/${quiz.quizId}`, { topicId: quiz.topicId, quizId: quiz.quizId, title: quiz.title.trim() || quiz.quizId })
  return { title: input.title.trim(), route: input.route, provider: input.provider, quizzes: [...unique.values()] }
}

export const convertLatexTaskId = (target: Pick<ConvertLatexTarget, "topicId" | "quizId">) => `latex-${target.topicId}-${target.quizId}`

const emptyCounts = (): ConvertLatexCounts => ({ quizzes: 0, checked: 0, converted: 0, unchanged: 0, refused: 0, dynamicUpdated: 0, dynamicFailed: 0, failed: 0 })

export function convertLatexContext(request: ConvertLatexRequest): Record<string, unknown> {
  return {
    convertLatex: { title: request.title, route: request.route, provider: request.provider },
    latexTargets: request.quizzes,
    latexCounts: emptyCounts(),
    jobTasks: request.quizzes.map(quiz => createJobTask(convertLatexTaskId(quiz), quiz.title)),
  }
}

export function storedConvertLatexRequest(job: AiMigrationJob): ConvertLatexRequest {
  return parseConvertLatexRequest({ ...(job.context.convertLatex as Record<string, unknown> ?? {}), quizzes: job.context.latexTargets })
}

export function convertLatexCounts(job: AiMigrationJob): ConvertLatexCounts {
  const stored = (job.context.latexCounts ?? {}) as Partial<ConvertLatexCounts>
  const counts = emptyCounts()
  for (const key of Object.keys(counts) as Array<keyof ConvertLatexCounts>) counts[key] = Number(stored[key]) || 0
  job.context.latexCounts = counts
  return counts
}

/** Static questions and context passages; linked source questions (`src`) are edited where they live. */
function isConvertible(question: ContentV2Question): question is CompetitionQuestionV2 {
  return question.type === "competition-question" && !question.src
}

/** Questions converted at the same time within one quiz. */
const questionConcurrency = 3

// Math that needs typesetting: fractions, roots, function notation such as f(x), powers written with ^, subscripts, and
// other structures (sums, logs, trig, absolute values, cases).
const needsLatexPattern = new RegExp([
  "[0-9a-zA-Z)]\\s*/\\s*[0-9a-zA-Z(]", // 3/4, (a+b)/c
  "[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞⁄]", // Unicode fractions (½x – 1): fractions always use LaTeX
  "√|∛|∜|\\bsqrt\\b", // roots
  "(?:^|[^A-Za-z])[a-zA-Z]\\((?=[^)]*[A-Za-z0-9])", // f(x), P(29)
  "[0-9a-zA-Z)\\]]\\s*\\^", // x^2, 2^(n+1)
  "[a-zA-Z]_\\{?[0-9a-zA-Z]", // a_1
  "\u0305", // a bar stored as a mark after each letter
  "[∑∏∫∮∞]|\\b(?:log|ln|sin|cos|tan|cot|lim)\\b", // sums, integrals, logs, trig, limits
  "\\|[^|\\n]*[a-zA-Z0-9][^|\\n]*\\|", // |x - 1| (Markdown table rows are left out before this check)
].join("|"))
// A Markdown table row starts and ends with a pipe; a line such as "| | | x – 2561| + 2561 | – 2561 | = 543 ?" is math.
const outsideLatex = (text: string) => hideMoneyDollars(text)
  .replace(/^\s*\|.*\|\s*$/gm, " ")
  .replace(/\$\$[\s\S]*?\$\$/g, " ").replace(/\$[^$\n]*\$/g, " ")
  .replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/asset:\S+/g, " ")
const latexSegments = (text: string) => [...hideMoneyDollars(text).matchAll(/\$\$([\s\S]*?)\$\$|\$([^$\n]*)\$/g)].map(match => match[1] ?? match[2] ?? "")

// Simple math (2 × 2 × 2 = 8, {a} ⊂ x, d₁) is written in LaTeX too, so that every question shows math the same way.
const simpleMathPattern = new RegExp([
  "[A-Za-z0-9)\\]}²³°]\\s*[=×÷−+<>≤≥≠⊂⊆⊃⊇∈∉∪∩]\\s*[A-Za-z0-9({\\[−∠√]", // 2 × 9 = 18, x = S, {a} ⊂ x
  "[⊂⊆⊃⊇∈∉∪∩∠√π∞²³]", // set, angle and other math symbols
  "[a-zA-Z][₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]", // d₁
  "\\{[^{}\\n]*[A-Za-z0-9][^{}\\n]*\\}", // {a, b}
  "\\d\\s*-\\s*\\d", // 8 - 2
].join("|"))

const fieldTexts = (record: ContestQuizQuestionRecord) => [...staticLatexFields(structuredClone(record)).values()].map(field => field.text)

const hasPicture = (text: string) => /asset:/.test(text)

/** True when some text field has math outside LaTeX; other questions are skipped without an AI call. */
export function hasUnformattedMath(record: ContestQuizQuestionRecord) {
  return fieldTexts(record).map(outsideLatex).some(text => hasStyledMathSymbols(text) || needsLatexPattern.test(text) || simpleMathPattern.test(text) || hasIndexedGroup(text))
}

/** Pictures in the question or its choices may show only text or a formula. Only the AI can tell them from figures. */
export function hasPossibleFormulaPicture(record: ContestQuizQuestionRecord) {
  return (Array.isArray(record.image_datas) && record.image_datas.length > 0)
    || [...staticLatexFields(structuredClone(record))].some(([id, field]) => !id.startsWith("explanation.") && hasPicture(field.text))
}

/** Keeps only edits that add LaTeX. */
export function meaningfulLatexEdits(record: ContestQuizQuestionRecord, edits: Array<{ id: string; text: string }>) {
  const fields = staticLatexFields(structuredClone(record))
  return edits.filter(edit => {
    const [before, after] = [latexSegments(fields.get(edit.id)?.text ?? ""), latexSegments(edit.text)]
    return edit.text !== fields.get(edit.id)?.text && (after.length > before.length || after.some(segment => !before.includes(segment)))
  })
}

const unicodeToLatex: Record<string, string> = { "×": "\\times", "÷": "\\div", "−": "-", "≤": "\\le", "≥": "\\ge", "≠": "\\ne", "·": "\\cdot" }
const plainMath = (text: string) => text.replace(/[×÷−≤≥≠·]/g, symbol => ` ${unicodeToLatex[symbol]} `).replace(/\s+/g, " ").trim()
const operator = "[+\\-−×÷=<>≤≥≠·]"
const operand = "(?:\\d+(?:[.,]\\d+)?(?![\\d.,]\\d)|[A-Za-z](?![A-Za-z]))"
// Two inline spans joined only by operators and numbers ("$a$ + $b$"), or a span followed or preceded by an
// operator and a number or single letter ("$a$ = 73", "2 × $a$").
const betweenSpans = new RegExp(`\\$([^$\\n]+)\\$((?:\\s*${operator}\\s*(?:${operand}\\s*${operator}\\s*)*))\\$([^$\\n]+)\\$`)
const afterSpan = new RegExp(`\\$([^$\\n]+)\\$((?:\\s*${operator}\\s*${operand})+)(?![\\w$])`)
const beforeSpan = new RegExp(`(?<![\\w$\\\\${moneyDollar}]|\\d[.,])((?:${operand}\\s*${operator}\\s*)+)\\$([^$\\n]+)\\$`)

/** Puts one expression into one LaTeX span instead of LaTeX pieces mixed with plain operators and numbers. Prices stay text. */
export function mergeLatexSpans(text: string) {
  let current = hideMoneyDollars(text)
  for (let pass = 0; pass < 20; pass += 1) {
    const next = unifyIndexedGroups(current)
      .replace(betweenSpans, (_, left: string, middle: string, right: string) => `$${left.trim()} ${plainMath(middle)} ${right.trim()}$`)
      .replace(afterSpan, (_, math: string, tail: string) => `$${math.trim()} ${plainMath(tail)}$`)
      .replace(beforeSpan, (_, head: string, math: string) => `$${plainMath(head)} ${math.trim()}$`)
    if (next === current) break
    current = next
  }
  return showMoneyDollars(current)
}

const subscriptDigits = "₀₁₂₃₄₅₆₇₈₉"
const subscriptToPlain: Record<string, string> = Object.fromEntries([
  ...[...subscriptDigits].map((digit, index) => [digit, String(index)]),
  ...[..."ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"].map((letter, index) => [letter, "aehijklmnoprstuvx"[index]]),
])
const subscriptClass = `[${Object.keys(subscriptToPlain).join("")}]`
const ellipsis = "(?:\\.\\s*\\.\\s*\\.|…|⋯|\\\\[lc]?dots)"
const groupSeparator = "\\s*[,+\\-−×=<>≤≥]\\s*"
const plainIndexed = "[a-zA-Z]\\d{1,3}(?![\\w])"
// A list or sum of plain indexed variables: d1, d2, d3, . . ., d12 or a1 + a2 + ... + a10.
const plainIndexedGroup = new RegExp(`(?<![\\w$\\\\])${plainIndexed}(?:${groupSeparator}(?:${plainIndexed}|${ellipsis}))+`, "g")
const unicodeIndexed = `[a-zA-Z]${subscriptClass}+`
const groupItem = `(?:\\$[^$\\n]+\\$|${unicodeIndexed}|${ellipsis})`
// A list or expression whose items are LaTeX spans, Unicode-subscripted variables and ellipses.
const mixedGroup = new RegExp(`(?<![\\w\\\\])${groupItem}(?:${groupSeparator}${groupItem})+`, "g")

const usesCommas = (group: string) => /,/.test(group.replace(/\$[^$\n]*\$/g, ""))
const latexSubscripts = (text: string) => text.replace(new RegExp(`([a-zA-Z])(${subscriptClass}+)`, "g"), (_, name: string, index: string) => {
  const plain = [...index].map(character => subscriptToPlain[character]).join("")
  return `${name}_${plain.length > 1 ? `{${plain}}` : plain}`
})

/** A list or sum that repeats an indexed variable (d1, d2, . . ., d12), unlike labels such as "cells A1, B2". */
function hasIndexedGroup(text: string) {
  return (text.match(plainIndexedGroup) ?? []).some(group => {
    const names = [...group.matchAll(/([a-zA-Z])\d/g)].map(match => match[1])
    return names.length > 1 && new Set(names).size < names.length
  })
}

/**
 * One list or expression is all LaTeX or all Unicode: a group that has a LaTeX span becomes one LaTeX span, its
 * Unicode subscripts written as LaTeX subscripts (d₁, $d_2$ → $d_1, d_2$). Unicode subscripts inside a LaTeX span are
 * rewritten too.
 */
export function unifyIndexedGroups(text: string) {
  const merged = text.replace(mixedGroup, group => {
    const outside = group.replace(/\$[^$\n]*\$/g, " ")
    if (!/\$/.test(group) || !new RegExp(`${unicodeIndexed}|${ellipsis}`).test(outside)) return group
    const dots = usesCommas(group) ? "\\ldots" : "\\cdots"
    const pieces = group.split(/(\$[^$\n]+\$)/).map((piece, index) => index % 2
      ? piece.slice(1, -1).trim()
      : plainMath(latexSubscripts(piece.replace(new RegExp(ellipsis, "g"), ` ${dots} `))))
    return `$${pieces.filter(Boolean).join(" ").replace(/\s+,/g, ",").replace(/\s+/g, " ").trim()}$`
  })
  return merged.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, span => latexSubscripts(span).replace(/…/g, "\\ldots").replace(/⋯/g, "\\cdots"))
}

/** Job guidance on top of the /latex command. */
const fullLatexGuidance = "Convert every field: question text, choices and explanation, in both languages. Return an edit for every field that still has math outside LaTeX or a picture that shows only text or formulas."

type Outcome = { status: "converted" | "unchanged" | "skipped" | "cancelled"; dynamic?: "updated" | "failed"; message?: string; /** Refused edits and replaced images. */ note?: string; /** What a check refused, and where to compare and apply it. */ refused?: { reason: string; route: string } }

/** The question's pictures, so that formula images can become LaTeX. A missing file never stops the conversion: its image is kept. */
async function latexImagePaths(root: string, target: ConvertLatexTarget, record: ContestQuizQuestionRecord): Promise<string[]> {
  return withGroupedContentV3(root, () => questionImagePaths(root, target, record)).catch(() => [])
}

async function convertQuestion(
  root: string, target: ConvertLatexTarget, questionId: string, runtime: AiMigrationRuntime,
  validatePreview: DynamicPreviewValidator | undefined, sessionKey: string,
): Promise<Outcome> {
  const before = await withGroupedContentV3(root, () => loadContentV2Question(root, target.topicId, target.quizId, questionId))
  if (!isConvertible(before)) return { status: "skipped" }
  const record = questionRecord(before) as ContestQuizQuestionRecord
  if (isContextQuestion(before as { kind?: unknown })) (record as Record<string, unknown>).kind = (before as { kind?: unknown }).kind
  // LaTeX already split into pieces mixed with plain operators ("$P(29)$ = 2 × 9 = 18") is joined into one span without
  // the AI, also in questions with nothing left to convert.
  const joined = [...staticLatexFields(structuredClone(record))].flatMap(([id, field]) => {
    const text = mergeLatexSpans(field.text)
    return text === field.text ? [] : [{ id, text }]
  })
  const base = applyStaticLatexEdits(record, joined)
  let edits: Array<{ id: string; text: string }> = []
  let assets = before.assets
  let note: string | undefined
  let rejected: RejectedAiProposal | undefined
  if (hasUnformattedMath(base) || hasPossibleFormulaPicture(base)) {
    const result = await runtime.service.answerStaticQuestion({ question: base, formatLatex: true, comment: fullLatexGuidance, imagePaths: await latexImagePaths(root, target, base) })
    if (runtime.cancelled) return { status: "cancelled" }
    edits = meaningfulLatexEdits(base, (result.latexRevision ?? []).map(edit => ({ ...edit, text: mergeLatexSpans(edit.text) })))
    assets = result.latexImages?.body ?? before.assets
    if (result.rejected) rejected = { ...result.rejected, result: { ...result.rejected.result,
      latexRevision: result.rejected.result.latexRevision?.map(edit => ({ ...edit, text: mergeLatexSpans(edit.text) })) } }
    note = [result.latexNotes?.join(" "), rejected && "Compare and apply the refused result in the question's AI conversation."].filter(Boolean).join(" ") || undefined
  } else if (!joined.length) return { status: "unchanged", message: "no-math" }
  /** The refused part, for a person to compare and apply on the question's page. */
  const keepRejected = () => handOffRejected(runtime, root, target, questionId, { operation: "answer", instructions: "/latex",
    question: applyStaticLatexEdits(base, edits), ...(rejected ? { outcome: { rejected } } : {}) })
  const refusal = async (): Promise<Pick<Outcome, "refused">> => {
    const route = await keepRejected()
    return rejected && route ? { refused: { reason: rejected.reasons.join(" "), route } } : {}
  }
  if (!joined.length && !edits.length) return { status: "unchanged", message: note, ...await refusal() }
  const converted = applyStaticLatexEdits(base, edits)
  const proposed: CompetitionQuestionV2 = {
    ...before, assets,
    text: { ...before.text, en: converted.text_en as CompetitionQuestionV2["text"]["en"], ...(converted.text_vn === undefined ? {} : { vi: converted.text_vn as CompetitionQuestionV2["text"]["en"] }) },
    answer: converted.answer as CompetitionQuestionV2["answer"],
    explanation: converted.explanation as CompetitionQuestionV2["explanation"],
  }
  if (contentValuesEqual(
    { text: before.text, assets: before.assets, answer: before.answer, explanation: before.explanation },
    { text: proposed.text, assets: proposed.assets, answer: proposed.answer, explanation: proposed.explanation })) return { status: "unchanged", message: note, ...await refusal() }
  const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!contentValuesEqual(before, latest)) return false
    const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
    // A changed question needs both reviews again: the dynamic version is checked against Static.
    await saveContentV2Question(root, topic, quiz, {
      ...latest, text: proposed.text, assets: proposed.assets, answer: proposed.answer, explanation: proposed.explanation,
      status: latest.status === "reviewed" ? "pending" : latest.status,
      reviewStages: { static: false, dynamic: false },
    })
    return true
  }))
  if (!saved) return { status: "skipped", message: "The question was edited while it was being converted, so nothing was saved." }
  const refused = await refusal()
  if (runtime.cancelled || !before.dynamic || isContextQuestion(before as { kind?: unknown })) return { status: "converted", note, ...refused }
  if (!validatePreview) return { status: "converted", note, ...refused, dynamic: "failed", message: "Dynamic preview validation is unavailable." }
  try {
    const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, questionRecord(proposed)))
    const sync = await syncDynamicWithStatic({ root, topicId: target.topicId, quizId: target.quizId, quizTitle: target.title,
      // The question text may have changed too, so even a fixed template goes through the AI rather than an explanation copy.
      questionId, service: runtime.service, validatePreview, imagePaths, sessionKey, answerChanged: true })
    if (sync.status === "failed") return { status: "converted", note, ...refused, dynamic: "failed", message: sync.message }
    return { status: "converted", note, ...refused, ...(sync.status === "updated" ? { dynamic: "updated" as const } : {}) }
  } catch (cause) {
    if (runtime.cancelled) return { status: "converted", note, ...refused }
    if (isAiServiceUnavailableError(cause)) throw cause
    return { status: "converted", note, ...refused, dynamic: "failed", message: cause instanceof Error ? cause.message : String(cause) }
  }
}

const byQuestionNumber = (left: string, right: string) =>
  Number(left.match(/^q(\d+)/)?.[1] ?? 0) - Number(right.match(/^q(\d+)/)?.[1] ?? 0)

export async function runConvertLatex(
  job: AiMigrationJob, runtime: AiMigrationRuntime, root: string,
  persist: () => Promise<void>, validatePreview?: DynamicPreviewValidator,
) {
  const request = storedConvertLatexRequest(job)
  const counts = convertLatexCounts(job)
  const tasks = storedAiQuestionTasks(job)
  for (const target of request.quizzes) {
    await waitWhilePaused(runtime)
    if (runtime.cancelled) return
    const task = tasks.find(item => item.id === convertLatexTaskId(target))
    if (!task || task.status !== "pending") continue
    startJobTask(task)
    delete task.refused
    job.currentQuestion = target.title
    await persist()
    const details: string[] = []
    const tally = { converted: 0, unchanged: 0, noMath: 0, failed: 0 }
    const refused: Array<{ label: string; reason: string; route: string }> = []
    try {
      const questions = (await withGroupedContentV3(root, () => quizQuestions(root, target))).filter(isConvertible)
      task.total = questions.length
      task.completed = 0
      let next = 0
      let stopped = false
      const worker = async (workerIndex: number) => {
        while (!stopped && next < questions.length) {
          const question = questions[next++]
          await waitWhilePaused(runtime)
          if (runtime.cancelled) { stopped = true; return }
          job.currentQuestion = `${target.title} · ${question.id}`
          try {
            const outcome = await convertQuestion(root, target, question.id, runtime, validatePreview, `convert-latex:${target.topicId}/${target.quizId}:${workerIndex}`)
            if (outcome.status === "cancelled") { stopped = true; return }
            counts.checked += 1
            if (outcome.status === "converted") { counts.converted += 1; tally.converted += 1; details.push(`${question.id} ${outcome.refused ? "partly " : ""}converted to LaTeX.${outcome.note ? ` ${outcome.note}` : ""}`) }
            else if (outcome.status === "unchanged") { counts.unchanged += 1; tally.unchanged += 1; if (outcome.message === "no-math") tally.noMath += 1; else if (outcome.message) details.push(`${question.id} unchanged. ${outcome.message}`) }
            else if (outcome.message) details.push(`${question.id} skipped: ${outcome.message}`)
            if (outcome.refused) {
              counts.refused += 1
              refused.push({ label: question.id, ...outcome.refused })
              task.refused = refused.sort((left, right) => byQuestionNumber(left.label, right.label))
            }
            if (outcome.dynamic === "updated") counts.dynamicUpdated += 1
            if (outcome.dynamic === "failed") { counts.dynamicFailed += 1; details.push(`${question.id} dynamic version not updated (left unreviewed): ${outcome.message ?? "Validation failed."}`) }
          } catch (cause) {
            if (runtime.cancelled) { stopped = true; return }
            // An unavailable AI service stops the whole job; the other workers finish their current question first.
            if (isAiServiceUnavailableError(cause)) { stopped = true; throw cause }
            counts.failed += 1
            tally.failed += 1
            details.push(`${question.id} failed: ${cause instanceof Error ? cause.message : String(cause)}`)
          }
          task.completed = (task.completed ?? 0) + 1
          await persist()
        }
      }
      const results = await Promise.allSettled(Array.from({ length: Math.min(questionConcurrency, questions.length) }, (_, index) => worker(index)))
      if (runtime.cancelled) return
      const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")
      if (rejected) throw rejected.reason
      details.sort(byQuestionNumber)
      counts.quizzes += 1
      job.processed += 1
      job.succeeded += 1
      task.resultRoute = await answerVerificationQuizRoute(root, target).catch(() => undefined)
      finishJobTask(task, tally.failed ? "failed" : "completed",
        [`${tally.converted} converted · ${tally.unchanged} unchanged (${tally.noMath} had nothing to convert, skipped without AI)${refused.length ? ` · ${refused.length} not fully converted` : ""} · ${tally.failed} failed`, ...details])
    } catch (cause) {
      if (runtime.cancelled) return
      if (isAiServiceUnavailableError(cause)) throw cause
      const message = cause instanceof Error ? cause.message : String(cause)
      counts.failed += 1
      job.processed += 1
      job.failed += 1
      job.errors.push({ questionNo: target.title, message })
      finishJobTask(task, "failed", [...details, message])
    }
    await persist()
  }
}
