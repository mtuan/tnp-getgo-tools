import fs from "node:fs/promises";
import path from "node:path";
import { contextContent, contextReadableText, isContextQuestion } from "../../topics/domain/shared-context.js";
import { inlineImageAssetReferences } from "../../../shared/domain/inline-image-asset.js";

/**
 * The lead-in a question continues (its context question), as every AI path receives it: in `context.sharedContext`
 * of the request, with its images attached like the question's own. Without it, a question such as "How many goals
 * did France score?" cannot be solved, explained, translated or checked.
 */
export interface AiSharedContext {
  instruction: string;
  id: string;
  text_en: string;
  text_vn?: string;
  images: string[];
}

export const sharedContextInstruction = "This question continues the shared context below, which several questions use. "
  + "Read it first: its text and images are part of this question. Use it to solve, explain, translate or check the "
  + "question, but never copy it into the question's own text, answer or explanation, and never edit it.";

/** The shared context a question uses, read from its quiz's questions/ folder; undefined when it has none. */
export async function loadAiSharedContext(
  quizDirectory: string,
  question: { contextRef?: unknown; kind?: unknown },
): Promise<AiSharedContext | undefined> {
  if (isContextQuestion(question) || typeof question.contextRef !== "string" || !question.contextRef.trim()) return undefined;
  const id = question.contextRef.trim();
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) throw new Error(`Invalid context reference: ${id}`);
  const file = path.join(quizDirectory, "questions", `${id}.json`);
  const stored = JSON.parse(await fs.readFile(file, "utf8").catch(() => {
    throw new Error(`The context question ${id} that this question uses was not found.`);
  })) as { kind?: unknown; text?: { en?: unknown; vi?: unknown }; assets?: unknown; transcript?: { en?: string; vi?: string } };
  if (!isContextQuestion(stored)) throw new Error(`${id} is not a context question.`);
  const content = contextContent(stored);
  const words = contextReadableText(stored);
  return {
    instruction: sharedContextInstruction,
    id,
    text_en: words.en,
    ...(words.vi ? { text_vn: words.vi } : {}),
    images: content.images,
  };
}

/** The context's image references (`asset:…`), from its image list and inline in its text. */
export function sharedContextImageReferences(context: unknown): string[] {
  if (!context || typeof context !== "object") return [];
  const { images, text_en, text_vn } = context as Partial<AiSharedContext>;
  return [...new Set([
    ...(Array.isArray(images) ? images.filter((value): value is string => typeof value === "string" && value.startsWith("asset:")) : []),
    ...[text_en, text_vn].flatMap(text => typeof text === "string" ? inlineImageAssetReferences(text) : []),
  ])];
}

/** `context` with the question's shared context added, when it uses one. */
export async function withAiSharedContext<T extends Record<string, unknown>>(
  context: T,
  quizDirectory: string | undefined,
  question: { contextRef?: unknown; kind?: unknown },
): Promise<T & { sharedContext?: AiSharedContext }> {
  if (!quizDirectory) return context;
  const sharedContext = await loadAiSharedContext(quizDirectory, question);
  return sharedContext ? { ...context, sharedContext } : context;
}
