import { promises as fs } from "node:fs"
import path from "node:path"
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js"
import { withGroupedContentV3 } from "../../topics/repository/content-source.js"
import {
  assertContextQuestionUnused, contentQuizDirectory, loadContentV2Quiz, loadContentV2Topic, saveContentV2Question,
} from "../../topics/repository/content-v2-repository.js"
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js"
import { quizQuestions, type AnswerVerificationTarget } from "./answer-verification-jobs.js"
import type { AiMigrationRuntime } from "./ai-migration-runner.js"
import type { CliAiProvider } from "./cli-ai-provider.js"
import { isContextCrop } from "./context-crop-regions.js"
import { contextAsText, showContextsAsPrinted } from "./quiz-context-crops.js"
import { bodyImages, isCompetitionContext, joinedText, planContextFix, type ContextFixPlan, type ProposedContexts } from "./fix-contexts-plan.js"
import { withQuizWriteLock } from "./quiz-write-lock.js"

const string = { type: "string" }
const strings = { type: "array", items: string }
const object = (properties: Record<string, unknown>) =>
  ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties })
const outputSchema = object({
  contexts: { type: "array", items: object({
    contextId: string, key: string, text_en: string, text_vn: string, images: strings, printedBefore: string,
    questions: { type: "array", items: object({ questionId: string, text_en: string, text_vn: string }) },
  }) },
  standalone: strings,
  notes: strings,
})

// The rules live in the getgo-ai skill (references/import.md, "Fixing a quiz's contexts"); this is the task's contract.
const systemPrompt = "Fix the context questions of this quiz, following the getgo-ai skill's “Fixing a quiz's contexts” rules."
  + " context.questions lists the questions, context.currentContexts the contexts the quiz has now, and context.sourcePages"
  + " the PDF's text and pictures in reading order, when known. The quiz's pictures are attached; context.imageFiles gives"
  + " each one's reference and file name. Return the complete list of contexts the quiz should have, including those that"
  + " are already right. For each: contextId, the ID of the current context it keeps or corrects (empty for a new one);"
  + " key; text_en and text_vn; images, using only references from context.imageFiles; printedBefore, the ID of the first"
  + " question printed after it in the source, whether or not that question uses it; and questions, every question that"
  + " uses it, with its own text in text_en and text_vn after removing the lead-in and nothing else changed."
  + " List every remaining question ID in standalone: each question appears exactly once in the answer."
  + " In notes, name in one sentence each anything you could not fix, such as a shared picture that is not attached."

interface SourceDocument {
  pages?: Array<{ number?: number; elements?: Array<{ type?: string; text?: string | null; asset?: string | null }> }>
}

/** Each source page's text and pictures in reading order; pictures are named by file. Empty without an extraction. */
export async function sourcePageLines(quizDirectory: string): Promise<Array<{ page: number; lines: string[] }>> {
  const document = await fs.readFile(path.join(quizDirectory, "source-extract", "document.json"), "utf8")
    .then(value => JSON.parse(value) as SourceDocument).catch(() => undefined)
  return (document?.pages ?? []).map((page, index) => ({
    page: page.number ?? index + 1,
    lines: (page.elements ?? []).flatMap(element => element.type === "image" && element.asset
      ? [`[picture ${path.basename(element.asset)}]`]
      : element.text?.trim() ? [element.text.trim()] : []),
  })).filter(page => page.lines.length)
}

/** The quiz's body pictures that exist on disk, once each. */
async function quizImageFiles(root: string, target: AnswerVerificationTarget, questions: readonly CompetitionQuestionV2[]) {
  const directory = path.join(contentQuizDirectory(root, target.topicId, target.quizId), "assets")
  const references = new Map(questions.flatMap(question => [...bodyImages(question)]))
  const files = await Promise.all([...references.values()].map(async reference => {
    const relative = imageAssetPath(reference)
    if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes("..")) return undefined
    const file = path.join(directory, relative)
    return fs.access(file).then(() => ({ reference, file }), () => undefined)
  }))
  return files.filter((item): item is { reference: string; file: string } => Boolean(item))
}

/** Saves a plan under the quiz lock, only when no question changed since it was read. */
export async function saveContextFix(
  root: string, target: AnswerVerificationTarget, plan: ContextFixPlan, read: readonly CompetitionQuestionV2[],
) {
  await withQuizWriteLock(target.topicId, target.quizId, () => withGroupedContentV3(root, async () => {
    const [topic, quiz, latest] = await Promise.all([
      loadContentV2Topic(root, target.topicId), loadContentV2Quiz(root, target.topicId, target.quizId), quizQuestions(root, target),
    ])
    if (JSON.stringify(latest) !== JSON.stringify(read))
      throw new Error("The quiz was edited while the contexts were being checked. Nothing was changed; run the fix again.")
    // Contexts first and removals last, so no question ever names a context that is not there.
    for (const context of plan.contexts) await saveContentV2Question(root, topic, quiz, context)
    for (const update of plan.updates) await saveContentV2Question(root, topic, quiz, update.after)
    for (const context of plan.removed) {
      await assertContextQuestionUnused(root, target.topicId, target.quizId, context.id)
      await fs.rm(path.join(contentQuizDirectory(root, target.topicId, target.quizId), "questions", `${context.id}.json`))
    }
  }))
}

/**
 * Adds the crops to a plan: a context whose words did not change keeps the crop it has, and the others are cut out of
 * the PDF. Questions whose context gets its first picture are solved again, because they now see it.
 */
async function withPrintedContexts(root: string, directory: string, plan: ContextFixPlan, stored: readonly CompetitionQuestionV2[], codex: CliAiProvider) {
  const saved = new Map(stored.filter(isCompetitionContext).map(context => [context.id, context]))
  const removed = new Set(plan.removed.map(context => context.id))
  const contexts = new Map([...saved].filter(([id]) => !removed.has(id)))
  const toCrop: CompetitionQuestionV2[] = []
  for (const context of plan.contexts) {
    const before = saved.get(context.id)
    const same = before?.transcript && JSON.stringify(contextAsText(before).text) === JSON.stringify(context.text)
    contexts.set(context.id, same ? { ...context, text: before.text, transcript: before.transcript,
      assets: [...before.assets.filter(isContextCrop), ...context.assets] } : context)
  }
  for (const context of contexts.values()) if (!context.transcript) toCrop.push(context)
  const updated = new Map(plan.updates.map(update => [update.before.id, update]))
  const questions = stored.filter(question => !isCompetitionContext(question)).map(question => updated.get(question.id)?.after ?? question)
  const printed = await showContextsAsPrinted({ root, directory, contexts: toCrop, questions, generate: codex.generate.bind(codex) })
  plan.notes.push(...printed.notes)
  const unreviewed = { static: false, dynamic: false }
  for (const [id, context] of printed.contexts) contexts.set(id, { ...context, status: "pending", reviewStages: unreviewed })
  for (const [id, question] of printed.questions) {
    const update = updated.get(id)
    if (update) update.after = { ...question, reviewStages: unreviewed }
    else plan.updates.push({ before: stored.find(item => item.id === id)!, after: { ...question, reviewStages: unreviewed } })
  }
  const firstPicture = new Set(toCrop.filter(context => printed.contexts.has(context.id) && !bodyImages(context).size).map(context => context.id))
  plan.recheck = questions.filter(question => plan.recheck.includes(question.id) || firstPicture.has(question.contextRef ?? "")).map(question => question.id)
  plan.contexts = [...contexts.values()].filter(context => JSON.stringify(context) !== JSON.stringify(saved.get(context.id)))
}

/**
 * Compares a quiz's contexts with its source, then adds, corrects, links and removes them as unreviewed changes.
 * Returns the saved plan, or undefined when the job was cancelled.
 */
export async function fixQuizContexts(
  root: string, target: AnswerVerificationTarget, runtime: AiMigrationRuntime, codex: CliAiProvider,
): Promise<ContextFixPlan | undefined> {
  const { stored, questions, images, sourcePages, directory } = await withGroupedContentV3(root, async () => {
    const stored = (await quizQuestions(root, target))
      .filter((question): question is CompetitionQuestionV2 => question.type === "competition-question")
    // A context shown as a picture is compared by the words printed in it.
    const questions = stored.map(question => isCompetitionContext(question) ? contextAsText(question) : question)
    return { stored, questions, directory: contentQuizDirectory(root, target.topicId, target.quizId), images: await quizImageFiles(root, target, questions),
      sourcePages: await sourcePageLines(contentQuizDirectory(root, target.topicId, target.quizId)) }
  })
  if (!questions.some(question => !isCompetitionContext(question))) throw new Error("This quiz has no questions.")
  const content = (question: CompetitionQuestionV2) => ({
    text_en: joinedText(question.text.en), text_vn: joinedText(question.text.vi), images: question.assets,
  })
  const response = await codex.generate({
    promptCacheKey: "getgo-detect-contexts-fix",
    systemPrompt,
    payload: {
      task: "fix-shared-contexts", currentDate: new Date().toISOString().slice(0, 10),
      administratorInstructions: "Fix the context questions of this quiz.",
      context: {
        sourceOnly: true, contestId: target.topicId, quizId: target.quizId, title: target.title,
        currentContexts: questions.filter(isCompetitionContext).map(question => ({ contextId: question.id, ...content(question),
          questions: questions.filter(user => user.contextRef === question.id).map(user => user.id) })),
        questions: questions.filter(question => !isCompetitionContext(question)).map(question => ({
          questionId: question.id, ...content(question), contextId: question.contextRef ?? "",
          ...(question.sourceContent?.pages ? { sourcePages: question.sourceContent.pages } : {}),
        })),
        sourcePages,
        imageFiles: images.map(({ reference, file }) => ({ reference, file: path.basename(file) })),
        imagePaths: images.map(({ file }) => file),
      },
    },
    outputSchema,
  })
  if (runtime.cancelled) return undefined
  const plan = planContextFix(questions, response.output as unknown as ProposedContexts)
  await withPrintedContexts(root, directory, plan, stored, codex)
  if (runtime.cancelled) return undefined
  if (plan.contexts.length || plan.updates.length || plan.removed.length) await saveContextFix(root, target, plan, stored)
  return plan
}
