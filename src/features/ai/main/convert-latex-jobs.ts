import type { AiMigrationJob, ContestQuizQuestionRecord } from "../../../shared/domain/models.js"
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
import { withQuizWriteLock } from "./quiz-write-lock.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"

/**
 * "Convert LaTeX questions": formats the math that needs it (fractions, roots, f(x), ...) in every Static question of the chosen quizzes as LaTeX (the /latex
 * command), then has a dynamic version follow the changed Static question. Every changed question goes back to
 * unreviewed (both stages, since the dynamic version is checked against Static).
 */
export interface ConvertLatexTarget { topicId: string; quizId: string; title: string }
export interface ConvertLatexRequest { title: string; route: string; provider: AiCliProviderPreference; quizzes: ConvertLatexTarget[] }
export interface ConvertLatexCounts { quizzes: number; checked: number; converted: number; unchanged: number; dynamicUpdated: number; dynamicFailed: number; failed: number }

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

const emptyCounts = (): ConvertLatexCounts => ({ quizzes: 0, checked: 0, converted: 0, unchanged: 0, dynamicUpdated: 0, dynamicFailed: 0, failed: 0 })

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

// Math that reads poorly in plain Unicode text: fractions, roots, function notation such as f(x), powers written
// with ^, subscripts, and other structures (sums, logs, trig, absolute values, cases). Simple arithmetic, equalities,
// angles (∠ABC = 86°), degrees, ², ×, ÷ and ≤ read fine as Unicode and are left alone.
const needsLatexPattern = new RegExp([
  "[0-9a-zA-Z)]\\s*/\\s*[0-9a-zA-Z(]", // 3/4, (a+b)/c
  "[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞⁄]", // Unicode fractions (½x – 1): fractions always use LaTeX
  "√|∛|∜|\\bsqrt\\b", // roots
  "(?:^|[^A-Za-z])[a-zA-Z]\\((?=[^)]*[A-Za-z0-9])", // f(x), P(29)
  "[0-9a-zA-Z)\\]]\\s*\\^", // x^2, 2^(n+1)
  "[a-zA-Z]_\\{?[0-9a-zA-Z]", // a_1
  "[∑∏∫∮∞]|\\b(?:log|ln|sin|cos|tan|cot|lim)\\b", // sums, integrals, logs, trig, limits
  "\\|[^|\\n]*[a-zA-Z0-9][^|\\n]*\\|", // |x - 1| (Markdown table rows are left out before this check)
].join("|"))
// The same structures, once written as LaTeX.
const complexLatexPattern = /\\(?:d?t?frac|sqrt|sum|prod|int|oint|lim|log|ln|sin|cos|tan|cot|begin|binom|overline|left|right|lfloor|lceil|infty)|\^|_|(?:^|[^A-Za-z\\])[a-zA-Z]\((?=[^)]*[A-Za-z0-9])|\\\{|\\\}|\|/

// A Markdown table row starts and ends with a pipe; a line such as "| | | x – 2561| + 2561 | – 2561 | = 543 ?" is math.
const outsideLatex = (text: string) => text
  .replace(/^\s*\|.*\|\s*$/gm, " ")
  .replace(/\$\$[\s\S]*?\$\$/g, " ").replace(/\$[^$\n]*\$/g, " ")
  .replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/asset:\S+/g, " ")
const latexSegments = (text: string) => [...text.matchAll(/\$\$([\s\S]*?)\$\$|\$([^$\n]*)\$/g)].map(match => match[1] ?? match[2] ?? "")

// Simple math that reads fine as plain Unicode on its own (2 × 2 × 2 = 8, {a} ⊂ x, d₁, 86°), but is written in LaTeX in
// a question that uses LaTeX anywhere, so one question never mixes the two.
const simpleMathPattern = new RegExp([
  "[A-Za-z0-9)\\]}²³°]\\s*[=×÷−+<>≤≥≠⊂⊆⊃⊇∈∉∪∩]\\s*[A-Za-z0-9({\\[−∠√]", // 2 × 9 = 18, x = S, {a} ⊂ x
  "[⊂⊆⊃⊇∈∉∪∩∠√π∞²³]", // set, angle and other math symbols
  "[a-zA-Z][₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]", // d₁
  "\\{[^{}\\n]*[A-Za-z0-9][^{}\\n]*\\}", // {a, b}
  "\\d\\s*-\\s*\\d", // 8 - 2
].join("|"))

const fieldTexts = (record: ContestQuizQuestionRecord) => [...staticLatexFields(structuredClone(record)).values()].map(field => field.text)

/**
 * A question with LaTeX anywhere, or with math that needs it, is written fully in LaTeX: its simple math goes into LaTeX
 * too. Only a question with nothing that needs LaTeX keeps plain Unicode math.
 */
export function needsFullLatex(record: ContestQuizQuestionRecord) {
  const texts = fieldTexts(record)
  return texts.some(text => latexSegments(text).length > 0 || needsLatexPattern.test(outsideLatex(text)))
}

/** True when some text field has math outside LaTeX that needs it; other questions are skipped without an AI call. */
export function hasUnformattedMath(record: ContestQuizQuestionRecord) {
  const texts = fieldTexts(record)
  if (texts.some(text => needsLatexPattern.test(outsideLatex(text)))) return true
  // A question that already has LaTeX must not keep plain math next to it.
  return texts.some(text => latexSegments(text).length > 0) && texts.some(text => simpleMathPattern.test(outsideLatex(text)))
}

/**
 * Keeps only edits that add LaTeX. In a question that is not fully LaTeX, an edit whose new math is all simple
 * (∠DFB = ∠DBF, 86°, 2 × 9 = 18) is dropped, so the field keeps its plain Unicode text.
 */
export function meaningfulLatexEdits(record: ContestQuizQuestionRecord, edits: Array<{ id: string; text: string }>, full = needsFullLatex(record)) {
  const fields = staticLatexFields(structuredClone(record))
  return edits.filter(edit => {
    const before = new Set(latexSegments(fields.get(edit.id)?.text ?? ""))
    if (full) return edit.text !== fields.get(edit.id)?.text && latexSegments(edit.text).some(segment => !before.has(segment))
    // A degree sign or a number power is still simple: Unicode has ° and superscript digits (7²⁰¹⁹).
    return latexSegments(edit.text).some(segment => !before.has(segment)
      && complexLatexPattern.test(segment.replace(/\^\s*(?:\{\s*(?:\\circ|\d+)\s*\}|\\circ|\d)/g, "")))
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
const beforeSpan = new RegExp(`(?<![\\w$\\\\])((?:${operand}\\s*${operator}\\s*)+)\\$([^$\\n]+)\\$`)

/** Puts one expression into one LaTeX span instead of LaTeX pieces mixed with plain operators and numbers. */
export function mergeLatexSpans(text: string) {
  let current = text
  for (let pass = 0; pass < 20; pass += 1) {
    const next = unifyIndexedGroups(current)
      .replace(betweenSpans, (_, left: string, middle: string, right: string) => `$${left.trim()} ${plainMath(middle)} ${right.trim()}$`)
      .replace(afterSpan, (_, math: string, tail: string) => `$${math.trim()} ${plainMath(tail)}$`)
      .replace(beforeSpan, (_, head: string, math: string) => `$${plainMath(head)} ${math.trim()}$`)
    if (next === current) return current
    current = next
  }
  return current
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

/**
 * Simple subscripts stay plain text: a list or sum of indexed variables typed as letter + digits gets Unicode
 * subscripts (d1, d2, . . ., d12 → d₁, d₂, …, d₁₂). Only groups that repeat a variable letter are changed, so labels
 * such as "cells A1, B2" stay as they are. Text inside LaTeX is left alone.
 */
export function subscriptIndexedVariables(text: string) {
  return text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|!\[[^\]]*\]\([^)]*\)|asset:\S+)/).map((part, index) => index % 2 ? part : part.replace(plainIndexedGroup, group => {
    const names = [...group.matchAll(/([a-zA-Z])\d/g)].map(match => match[1])
    if (names.length < 2 || new Set(names).size === names.length) return group
    const dots = usesCommas(group) ? "…" : "⋯"
    return group
      .replace(new RegExp(ellipsis, "g"), dots)
      .replace(/([a-zA-Z])(\d+)/g, (_, name: string, digits: string) => name + [...digits].map(digit => subscriptDigits[Number(digit)]).join(""))
  })).join("")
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

/**
 * Job guidance on top of the /latex command. The AI is only asked about questions that have or need LaTeX, and those are
 * written fully in LaTeX; questions with only simple math are never sent and keep their plain Unicode text.
 */
const fullLatexGuidance = [
  "This question uses LaTeX, so write all of its math in LaTeX, in every field: question text, choices and explanation,",
  "in both languages. That includes fractions (also Unicode ones: ½x – 1 becomes $\\frac{1}{2}x - 1$), roots, powers,",
  "subscripts (d1 or d₁ becomes $d_1$), set notation ({a, b} becomes $\\{a, b\\}$, ⊂ becomes $\\subset$), simple",
  "arithmetic (2 × 2 × 2 = 8 becomes $2 \\times 2 \\times 2 = 8$), equations and inequalities, angles and degrees, and",
  "variables or point names used as math in a sentence (x becomes $x$). Never leave plain Unicode math next to LaTeX",
  "in the same question. Keep prose, ordinals such as 1st, answer letters (The answer is D) and a choice that is only a",
  "plain number as they are. Put each whole expression in one span, operators and numbers included: write",
  "$\\overline{2A} + \\overline{A9} = 73$, never $\\overline{2A}$ + $\\overline{A9}$ = 73.",
  "Return an edit for every field that still has math outside LaTeX.",
].join(" ")

type Outcome = { status: "converted" | "unchanged" | "skipped" | "cancelled"; dynamic?: "updated" | "failed"; message?: string }

async function convertQuestion(
  root: string, target: ConvertLatexTarget, questionId: string, runtime: AiMigrationRuntime,
  validatePreview: DynamicPreviewValidator | undefined, sessionKey: string,
): Promise<Outcome> {
  const before = await withGroupedContentV3(root, () => loadContentV2Question(root, target.topicId, target.quizId, questionId))
  if (!isConvertible(before)) return { status: "skipped" }
  const record = questionRecord(before) as ContestQuizQuestionRecord
  if (isContextQuestion(before as { kind?: unknown })) (record as Record<string, unknown>).kind = (before as { kind?: unknown }).kind
  // LaTeX already split into pieces mixed with plain operators ("$P(29)$ = 2 × 9 = 18") is joined into one span without
  // the AI, also in questions with nothing left to convert. In a question that stays plain (no LaTeX needed), indexed
  // lists get Unicode subscripts (d1, d2 → d₁, d₂); a question going fully LaTeX leaves them to the AI.
  const full = needsFullLatex(record)
  const joined = [...staticLatexFields(structuredClone(record))].flatMap(([id, field]) => {
    const text = mergeLatexSpans(full ? field.text : subscriptIndexedVariables(field.text))
    return text === field.text ? [] : [{ id, text }]
  })
  const base = applyStaticLatexEdits(record, joined)
  let edits: Array<{ id: string; text: string }> = []
  if (hasUnformattedMath(base)) {
    const result = await runtime.service.answerStaticQuestion({ question: base, formatLatex: true, comment: fullLatexGuidance, imagePaths: [] })
    if (runtime.cancelled) return { status: "cancelled" }
    edits = meaningfulLatexEdits(base, (result.latexRevision ?? []).map(edit => ({ ...edit, text: mergeLatexSpans(edit.text) })))
  } else if (!joined.length) return { status: "unchanged", message: "no-math" }
  if (!joined.length && !edits.length) return { status: "unchanged" }
  const converted = applyStaticLatexEdits(base, edits)
  const proposed: CompetitionQuestionV2 = {
    ...before,
    text: { ...before.text, en: converted.text_en as CompetitionQuestionV2["text"]["en"], ...(converted.text_vn === undefined ? {} : { vi: converted.text_vn as CompetitionQuestionV2["text"]["en"] }) },
    answer: converted.answer as CompetitionQuestionV2["answer"],
    explanation: converted.explanation as CompetitionQuestionV2["explanation"],
  }
  if (contentValuesEqual(
    { text: before.text, answer: before.answer, explanation: before.explanation },
    { text: proposed.text, answer: proposed.answer, explanation: proposed.explanation })) return { status: "unchanged" }
  const saved = await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const latest = await loadContentV2Question(root, target.topicId, target.quizId, questionId)
    if (!contentValuesEqual(before, latest)) return false
    const [topic, quiz] = await Promise.all([loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId)])
    // A changed question needs both reviews again: the dynamic version is checked against Static.
    await saveContentV2Question(root, topic, quiz, {
      ...latest, text: proposed.text, answer: proposed.answer, explanation: proposed.explanation,
      status: latest.status === "reviewed" ? "pending" : latest.status,
      reviewStages: { static: false, dynamic: false },
    })
    return true
  }))
  if (!saved) return { status: "skipped", message: "The question was edited while it was being converted, so nothing was saved." }
  if (runtime.cancelled || !before.dynamic || isContextQuestion(before as { kind?: unknown })) return { status: "converted" }
  if (!validatePreview) return { status: "converted", dynamic: "failed", message: "Dynamic preview validation is unavailable." }
  try {
    const imagePaths = await withGroupedContentV3(root, () => questionImagePaths(root, target, questionRecord(proposed)))
    const sync = await syncDynamicWithStatic({ root, topicId: target.topicId, quizId: target.quizId, quizTitle: target.title,
      // The question text may have changed too, so even a fixed template goes through the AI rather than an explanation copy.
      questionId, service: runtime.service, validatePreview, imagePaths, sessionKey, answerChanged: true })
    if (sync.status === "failed") return { status: "converted", dynamic: "failed", message: sync.message }
    return { status: "converted", ...(sync.status === "updated" ? { dynamic: "updated" as const } : {}) }
  } catch (cause) {
    if (runtime.cancelled) return { status: "converted" }
    if (isAiServiceUnavailableError(cause)) throw cause
    return { status: "converted", dynamic: "failed", message: cause instanceof Error ? cause.message : String(cause) }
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
    job.currentQuestion = target.title
    await persist()
    const details: string[] = []
    const tally = { converted: 0, unchanged: 0, noMath: 0, failed: 0 }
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
            if (outcome.status === "converted") { counts.converted += 1; tally.converted += 1; details.push(`${question.id} converted to LaTeX.`) }
            else if (outcome.status === "unchanged") { counts.unchanged += 1; tally.unchanged += 1; if (outcome.message === "no-math") tally.noMath += 1 }
            else if (outcome.message) details.push(`${question.id} skipped: ${outcome.message}`)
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
        [`${tally.converted} converted · ${tally.unchanged} unchanged (${tally.noMath} needed no LaTeX, skipped without AI) · ${tally.failed} failed`, ...details])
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
