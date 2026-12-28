import { promises as fs } from "node:fs"
import path from "node:path"
import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js"
import { contextReadableText, contextShownAsImages } from "../../topics/domain/shared-context.js"
import { isAiServiceUnavailableError } from "./ai-service-availability.js"
import { cropShowsPicture, isContextCrop, printedQuestionBoxes, type SourcePage } from "./context-crop-regions.js"
import type { CliAiProvider } from "./cli-ai-provider.js"

type SharedQuestion = Pick<CompetitionQuestionV2, "id" | "text" | "assets" | "contextRef" | "sourceContent">
type ContextQuestion = Pick<CompetitionQuestionV2, "id" | "text" | "assets" | "transcript">
/** One `question-map.json` entry: the source elements of a question or context. */
export interface SourceMapping { questionId: string; elementIds: string[] }

export interface PrintedContexts<C, Q> {
  /** The contexts now shown as pictures, by ID. Contexts not listed keep their text. */
  contexts: Map<string, C>
  /** Questions that no longer repeat a picture their context's crop shows, by ID. */
  questions: Map<string, Q>
  notes: string[]
}

/** A context with its words back in its text and without its crops, as a model or planner compares it. */
export function contextAsText<T extends ContextQuestion>(context: T): T {
  if (!context.transcript) return context
  const { transcript: _transcript, ...rest } = context
  const { en, vi } = contextReadableText(context)
  return { ...rest, text: { en, ...(vi ? { vi } : {}) }, assets: context.assets.filter(reference => !isContextCrop(reference)) } as T
}

const readJson = async <T>(file: string) => JSON.parse(await fs.readFile(file, "utf8")) as T
const numberOf = (id: string, index: number) => Number(id.match(/^q0*(\d+)/)?.[1] ?? index + 1)

/**
 * Shows each context as it is printed: a picture cut out of the quiz's PDF with its title, layout and artwork. The
 * words move to `transcript`. Nothing is saved except the new files in `assets/`. When the PDF is missing or a context
 * cannot be cut out cleanly, it keeps its text and a note says so.
 */
export async function showContextsAsPrinted<C extends ContextQuestion, Q extends SharedQuestion>({ root, directory, pdf, mapping, contexts, questions, generate }: {
  /** The quiz repository, which holds the PDF tools. */
  root: string
  /** The quiz folder, with `source-extract/` and `assets/`. */
  directory: string
  pdf?: string
  /** The question map, when it is not saved yet. */
  mapping?: readonly SourceMapping[]
  contexts: readonly C[]
  /** Every numbered question, already linked to its context. */
  questions: readonly Q[]
  generate: CliAiProvider["generate"]
}): Promise<PrintedContexts<C, Q>> {
  const result: PrintedContexts<C, Q> = { contexts: new Map(), questions: new Map(), notes: [] }
  if (!contexts.length) return result
  const file = pdf ?? path.join(directory, "source.pdf")
  try {
    // Loaded when needed: the PDF renderer uses Electron, which the planning code and its tests run without.
    const { cropContextsFromSource } = await import("./context-source-crops.js")
    const pages = (await readJson<{ pages: SourcePage[] }>(path.join(directory, "source-extract", "document.json"))).pages
    const map = mapping ?? await readJson<{ questions: SourceMapping[] }>(path.join(directory, "source-extract", "question-map.json"))
      .then(saved => saved.questions, () => [])
    const elements = new Map(pages.flatMap(page => page.elements.map(element => [element.id, { ...element, page: page.number }] as const)))
    const elementsOf = (id: string) => (map.find(entry => entry.questionId === id)?.elementIds ?? []).flatMap(elementId => elements.get(elementId) ?? [])
    const pagesOf = (question: Q) => [...elementsOf(question.id).map(element => element.page), ...(question.sourceContent?.pages ?? [])]
    const usersOf = (context: C) => questions.filter(question => question.contextRef === context.id)
    const words = contexts.map(context => contextReadableText(context).en).join("\n")
    const crops = await cropContextsFromSource({
      root, pdf: file, pages, assets: path.join(directory, "assets"), generate,
      contexts: contexts.map(context => ({
        id: context.id, text: contextReadableText(context).en, images: context.assets.filter(reference => !isContextCrop(reference)),
        questions: usersOf(context).map(question => numberOf(question.id, questions.indexOf(question))).sort((left, right) => left - right),
        pages: [...new Set([...elementsOf(context.id).map(element => element.page), ...usersOf(context).flatMap(pagesOf)])].sort((left, right) => left - right),
      })),
      questionBoxes: questions.flatMap((question, index) => printedQuestionBoxes(numberOf(question.id, index), elementsOf(question.id), words)),
    })
    for (const context of contexts) {
      const crop = crops.get(context.id)
      if (!crop) continue
      result.contexts.set(context.id, contextShownAsImages(context, crop.images))
      for (const question of usersOf(context)) {
        const assets = question.assets.filter(reference => !cropShowsPicture(reference, crop.regions, pages))
        if (assets.length !== question.assets.length) result.questions.set(question.id, { ...question, assets })
      }
    }
    const kept = contexts.filter(context => !result.contexts.has(context.id)).map(context => context.id)
    if (kept.length) result.notes.push(`Not cut out of the PDF, so shown as before: ${kept.join(", ")}.`)
  } catch (cause) {
    if (isAiServiceUnavailableError(cause)) throw cause
    const missing = (cause as NodeJS.ErrnoException).code === "ENOENT"
    result.contexts.clear()
    result.questions.clear()
    result.notes.push(`The contexts were not cut out of the PDF, so they are shown as before: ${missing ? "the quiz has no source PDF or extraction" : cause instanceof Error ? cause.message : String(cause)}.`)
  }
  return result
}
