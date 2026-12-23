import type { CompetitionQuestionV2, ContentV2Question } from "../../topics/domain/content-v2.js"
import { contextQuestionKind, isContextQuestion } from "../../topics/domain/shared-context.js"
import { imageAssetPath } from "../../../shared/domain/image-asset-reference.js"
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js"

/** One context as the AI says the quiz should have it. `contextId` names the current context it corrects, else "". */
export interface ProposedContext {
  contextId: string
  key: string
  text_en: string
  text_vn: string
  images: string[]
  /** The first question printed after the context, which may use another context. */
  printedBefore: string
  questions: Array<{ questionId: string; text_en: string; text_vn: string }>
}

export interface ProposedContexts {
  contexts: ProposedContext[]
  /** Every question that uses no context, so a forgotten question is never unlinked by accident. */
  standalone: string[]
  /** What the AI could not fix, such as a shared picture the quiz does not have. */
  notes: string[]
}

export interface ContextFixPlan {
  /** New and corrected contexts, ready to save. Contexts that were already right are not listed. */
  contexts: CompetitionQuestionV2[]
  updates: Array<{ before: CompetitionQuestionV2; after: CompetitionQuestionV2 }>
  /** Contexts no question uses any more. */
  removed: CompetitionQuestionV2[]
  /** Questions that now see text or pictures they did not have when they were solved. */
  recheck: string[]
  /** "ctx-story: q1, q2" for every context of the fixed quiz, in order. */
  groups: string[]
  notes: string[]
}

export const joinedText = (value: unknown) => Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : ""
export const isCompetitionContext = (question: ContentV2Question) => isContextQuestion(question as { kind?: unknown })

export const contextSlug = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)

/** A free `ctx-…` ID for a context key; claims it in `ids`. */
export function claimContextId(key: string, index: number, ids: Set<string>) {
  const base = `ctx-${contextSlug(key) || String(index + 1)}`
  let id = base
  for (let suffix = 2; ids.has(id); suffix++) id = `${base}-${suffix}`
  ids.add(id)
  return id
}

const compact = (value: string) => value.replace(/\s+/g, " ").trim()
// Words only, so punctuation, Markdown and image references do not count as a difference.
const words = (value: string) => value.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").toLowerCase().normalize("NFC")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
const imagePathOf = (reference: string) => imageAssetPath(reference) ?? reference

/** The images a question or context shows in its body, by asset path. */
export function bodyImages(question: Pick<CompetitionQuestionV2, "assets" | "text">): Map<string, string> {
  const references = [...question.assets,
    ...inlineImageAssetReferences(joinedText(question.text.en)), ...inlineImageAssetReferences(joinedText(question.text.vi))]
  return new Map(references.map(reference => [imagePathOf(reference), reference]))
}

/** `next` when it only removes text that the context now holds; otherwise the original. */
function withoutLeadIn(original: string, next: string, context: string, contextImages: ReadonlySet<string>) {
  const [before, after] = [compact(original), compact(next)]
  if (!after || after === before) return original
  const at = before.indexOf(after)
  if (at < 0) return original
  const removed = [before.slice(0, at), before.slice(at + after.length)]
  const held = ` ${words(context)} `
  const textHeld = removed.map(words).every(part => !part || held.includes(` ${part} `))
  const imagesHeld = removed.flatMap(part => inlineImageAssetReferences(part)).every(reference => contextImages.has(imagePathOf(reference)))
  return textHeld && imagesHeld ? next.trim() : original
}

const sameJson = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
const unreviewed = { static: false, dynamic: false }

/**
 * Turns the AI's list of contexts into the changes that make the quiz match it. The quiz never loses content: images
 * only move between questions and contexts, and a question's text only loses a lead-in its context holds.
 * Throws when the answer is incomplete, so nothing is saved.
 */
export function planContextFix(questions: readonly ContentV2Question[], proposed: ProposedContexts): ContextFixPlan {
  const all = questions.filter((question): question is CompetitionQuestionV2 => question.type === "competition-question")
    .sort((left, right) => left.order - right.order)
  const numbered = new Map(all.filter(question => !isCompetitionContext(question)).map(question => [question.id, question]))
  const current = new Map(all.filter(isCompetitionContext).map(question => [question.id, question]))
  const quizImages = new Map(all.flatMap(question => [...bodyImages(question)]))
  const ids = new Set(questions.map(question => question.id))
  const notes = proposed.notes.map(compact).filter(Boolean)
  const claimed = new Map<string, { context: CompetitionQuestionV2; text_en: string; text_vn: string }>()
  const final: Array<{ context: CompetitionQuestionV2; users: CompetitionQuestionV2[] }> = []
  const dropped = new Set<string>()

  for (const [index, item] of proposed.contexts.entries()) {
    const label = item.contextId || item.key || `#${index + 1}`
    const existing = final.some(entry => entry.context.id === item.contextId) ? undefined : current.get(item.contextId)
    const users = item.questions.filter((user, position) => numbered.has(user.questionId) && !claimed.has(user.questionId)
      && item.questions.findIndex(other => other.questionId === user.questionId) === position)
    const unknown = item.images.filter(reference => !quizImages.has(imagePathOf(reference)))
    if (unknown.length) notes.push(`Context ${label}: ignored pictures the quiz does not have (${unknown.join(", ")}).`)
    const shownNow = existing ? bodyImages(existing) : new Map<string, string>()
    const images = [...new Map(item.images.map(imagePathOf).filter(file => quizImages.has(file)).map(file => [file, shownNow.get(file) ?? quizImages.get(file)!])).values()]
    const en = item.text_en.trim() || joinedText(existing?.text.en)
    // A single question's lead-in belongs in that question, unless someone already made it a context.
    if ((!en && !images.length) || users.length < (existing ? 1 : 2)) {
      notes.push(`Ignored context ${label}: it needs content and at least two questions.`)
      item.questions.forEach(user => dropped.add(user.questionId))
      continue
    }
    const vi = item.text_vn.trim() || joinedText(existing?.text.vi)
    const linked = users.map(user => numbered.get(user.questionId)!).sort((left, right) => left.order - right.order)
    // Where the source prints it, and never after a question that uses it.
    const first = Math.min(linked[0].order, numbered.get(item.printedBefore)?.order ?? Infinity)
    const previous = [...numbered.values()].filter(question => question.order < first).at(-1)?.order ?? first - 1
    let order = (previous + first) / 2
    // A context printed right after another one follows it.
    while (final.some(entry => entry.context.order >= order && entry.context.order < first))
      order = (Math.max(...final.map(entry => entry.context.order).filter(value => value < first)) + first) / 2
    const placed = existing && existing.order > previous && existing.order < first
    const inline = new Set([...inlineImageAssetReferences(en), ...inlineImageAssetReferences(vi)].map(imagePathOf))
    const context: CompetitionQuestionV2 = {
      ...(existing ?? { schemaVersion: 2, id: claimContextId(item.key, index, ids), type: "competition-question",
        kind: contextQuestionKind, status: "pending", answer: {} }),
      order: placed ? existing.order : order,
      text: { ...existing?.text,
        ...(existing && joinedText(existing.text.en) === en ? {} : { en }),
        ...(vi === joinedText(existing?.text.vi) ? {} : { vi }) },
      assets: images.filter(reference => !inline.has(imagePathOf(reference))),
    } as CompetitionQuestionV2
    final.push({ context, users: linked })
    users.forEach(user => claimed.set(user.questionId, { context, text_en: user.text_en, text_vn: user.text_vn }))
  }

  const missing = [...numbered.keys()].filter(id => !claimed.has(id) && !dropped.has(id) && !proposed.standalone.includes(id))
  if (missing.length) throw new Error(`The AI did not say which context ${missing.join(", ")} should use. Nothing was changed; run the fix again.`)

  const updates: ContextFixPlan["updates"] = []
  const recheck: string[] = []
  for (const question of numbered.values()) {
    const use = claimed.get(question.id)
    const old = question.contextRef ? current.get(question.contextRef) : undefined
    const after: CompetitionQuestionV2 = { ...question, text: { ...question.text }, assets: question.assets }
    if (use) {
      const shown = bodyImages(use.context)
      const paths = new Set(shown.keys())
      const [en, vi] = [joinedText(question.text.en), joinedText(question.text.vi)]
      const nextEn = withoutLeadIn(en, use.text_en, joinedText(use.context.text.en), paths)
      const nextVi = vi ? withoutLeadIn(vi, use.text_vn, joinedText(use.context.text.vi), paths) : ""
      if (nextEn !== en) after.text.en = nextEn
      if (nextVi !== vi) after.text.vi = nextVi
      after.assets = question.assets.filter(reference => !paths.has(imagePathOf(reference)))
      after.contextRef = use.context.id
      const seenImages = new Set([...bodyImages(question).keys(), ...(old ? bodyImages(old).keys() : [])])
      const seenText = ` ${words(`${old ? joinedText(old.text.en) : ""}\n${en}`)} `
      const newText = words(joinedText(use.context.text.en))
      if ([...paths].some(file => !seenImages.has(file)) || (newText && !seenText.includes(` ${newText} `))) recheck.push(question.id)
    } else delete after.contextRef
    if (after.contextRef !== question.contextRef || !sameJson(after.text, question.text) || !sameJson(after.assets, question.assets))
      updates.push({ before: question, after: { ...after, reviewStages: unreviewed } })
  }

  const removed = [...current.values()].filter(context => !final.some(entry => entry.context.id === context.id))
  const afterwards = new Map(updates.map(update => [update.before.id, update.after]))
  const kept = new Set([...final.map(entry => entry.context), ...[...numbered.values()].map(question => afterwards.get(question.id) ?? question)]
    .flatMap(question => [...bodyImages(question).keys()]))
  const lost = [...quizImages.keys()].filter(file => !kept.has(file))
  if (lost.length) throw new Error(`The AI left out ${lost.join(", ")}. Nothing was changed; run the fix again.`)

  final.sort((left, right) => left.context.order - right.context.order)
  return {
    contexts: final.map(entry => entry.context).filter(context => !sameJson(context, current.get(context.id)))
      .map(context => ({ ...context, status: "pending" as const, reviewStages: unreviewed })),
    updates, removed, recheck, notes,
    groups: final.map(entry => `${entry.context.id}: ${entry.users.map(user => user.id).join(", ")}`),
  }
}
