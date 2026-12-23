/**
 * Context questions: a lead-in (a passage, rules, a table) that several questions of a competition quiz use, such as
 * "The following information is needed to answer questions 22 to 24".
 *
 * A context is a competition question with `kind: "context"`, stored in `questions/` like any other and placed by its
 * `order` (a fraction, such as 20.5, puts it between two questions without renumbering them). It has text and images
 * only: no answer, no explanation, no number and no score. A context cut out of its PDF is shown as that picture, with
 * its words kept in `transcript` for the AI and the translation. It is labelled with a letter (Context A, B, …) in order.
 *
 * The link goes one way: a question that uses a context names it in `contextRef`; which questions use a context is
 * derived from those references, never stored on the context.
 *
 * When published, a context is not a question document: a copy of it travels inside each question that uses it
 * (`sharedContexts`), and the player shows it as a lettered step before the first of those questions.
 *
 * The renderer imports this module, so it must not import content-v2.ts (which uses node:crypto).
 */

export const contextQuestionKind = "context";

interface QuestionLike {
  id: string;
  order: number;
  type?: string;
  kind?: string;
  contextRef?: string;
}

/** The copy of a context published inside each question that uses it, so the player needs no extra read. */
export interface PublishedSharedContext {
  id: string;
  /** "A", "B", …: the context's letter among the quiz's contexts. */
  label: string;
  content: { en: string; vi?: string; images: string[] };
  /** The numbers of the questions that use this context, in order (for "Use for questions 22–24"). */
  questionNos: number[];
}

export function isContextQuestion(question: { kind?: unknown } | undefined | null): boolean {
  return question?.kind === contextQuestionKind;
}

/** A question's number: from a `qN` ID, else its position. A context's fractional order gives a fractional number. */
export function questionNumberOf(question: { id: string; order: number }): number {
  const match = question.id.match(/^q(\d+)$/i);
  return Number(match?.[1] ?? question.order + 1);
}

/** "A" … "Z", then "AA", "AB", …. */
export function contextLetter(index: number): string {
  let value = index + 1;
  let label = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

function byPosition<T extends { id: string; order: number }>(questions: readonly T[]): T[] {
  return [...questions].sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

/** Each context question's letter, by ID, in quiz order. */
export function contextLetters(questions: readonly QuestionLike[]): Map<string, string> {
  return new Map(byPosition(questions.filter(isContextQuestion)).map((question, index) => [question.id, contextLetter(index)]));
}

/** The numbers of the questions that use each context, by context ID, in question order. */
export function contextUsage(questions: readonly QuestionLike[]): Map<string, number[]> {
  const usage = new Map<string, number[]>();
  for (const question of byPosition(questions)) {
    if (!question.contextRef || isContextQuestion(question)) continue;
    usage.set(question.contextRef, [...(usage.get(question.contextRef) ?? []), questionNumberOf(question)]);
  }
  return usage;
}

/** Broken links: a reference to a question that does not exist or is not a context, or a context that uses one. */
export function contextReferenceErrors(questions: readonly QuestionLike[]): string[] {
  const byId = new Map(questions.map(question => [question.id, question]));
  return questions.flatMap(question => {
    if (!question.contextRef) return [];
    if (isContextQuestion(question)) return [`Context question ${question.id} cannot use another context.`];
    const target = byId.get(question.contextRef);
    if (!target) return [`Question ${question.id} uses the context question “${question.contextRef}”, which does not exist.`];
    if (!isContextQuestion(target)) return [`Question ${question.id} uses “${question.contextRef}” as its context, but that is not a context question.`];
    return [];
  });
}

/** "22–24", "22, 24" or "22". */
export function formatQuestionRange(numbers: readonly number[]): string {
  if (!numbers.length) return "";
  const sorted = [...new Set(numbers)].sort((left, right) => left - right);
  const consecutive = sorted.every((value, index) => index === 0 || value === sorted[index - 1] + 1);
  if (sorted.length > 1 && consecutive) return `${sorted[0]}–${sorted.at(-1)}`;
  return sorted.join(", ");
}

function joinedText(value: unknown): string {
  if (Array.isArray(value)) return value.filter(item => typeof item === "string").join("\n");
  return typeof value === "string" ? value : "";
}

/** A context question's content in the published shape: its text and its images. */
export function contextContent(question: { text?: { en?: unknown; vi?: unknown }; assets?: unknown }): PublishedSharedContext["content"] {
  const vi = joinedText(question.text?.vi);
  return {
    en: joinedText(question.text?.en),
    ...(vi.trim() ? { vi } : {}),
    images: Array.isArray(question.assets) ? question.assets.filter((item): item is string => typeof item === "string") : [],
  };
}

interface ReadableContext {
  text?: { en?: unknown; vi?: unknown };
  assets?: unknown;
  transcript?: { en?: string; vi?: string };
}

/** Everything a context says: its shown text, then the words printed in its picture. Never shown to players. */
export function contextReadableText(question: ReadableContext): { en: string; vi: string } {
  const both = (language: "en" | "vi") => [joinedText(question.text?.[language]), question.transcript?.[language] ?? ""]
    .filter(text => text.trim()).join("\n");
  return { en: both("en"), vi: both("vi") };
}

/** Removes the `image:p3-image-2` markers a transcription uses for pictures inside its text. */
export const withoutSourceMarkers = (text: string) => text.replace(/[ \t]*\bimage:p\d+-[a-z0-9_-]+/gi, "");

/** The context shown as `images`, with its text moved to `transcript`. Inline pictures are part of the new images. */
export function contextShownAsImages<T extends ReadableContext>(question: T, images: string[]): T & { transcript: { en: string; vi?: string } } {
  const plain = (text: string) => withoutSourceMarkers(text).replace(/!\[[^\]]*\]\(asset:[^)]*\)/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const words = contextReadableText(question);
  return { ...question, text: { en: "" }, assets: images,
    transcript: { en: plain(words.en), ...(words.vi.trim() ? { vi: plain(words.vi) } : {}) } };
}

/**
 * An order just before the question at `first`. Contexts placed one after another before the same question keep that
 * sequence: `taken` holds the orders already given to contexts.
 */
export function orderBefore(first: number, taken: ReadonlySet<number>): number {
  let order = first - 0.5;
  while (taken.has(order)) order = (order + first) / 2;
  return order;
}

type PublishableQuestion = QuestionLike & { text?: { en?: unknown; vi?: unknown }; assets?: unknown };

/**
 * The questions as players get them: context questions removed, and each question that uses one carrying a copy of
 * it in `sharedContexts`. Throws on a broken reference, so a broken link never reaches students.
 */
export function withPublishedContexts<T extends PublishableQuestion>(
  questions: readonly T[],
): Array<T & { sharedContexts?: PublishedSharedContext[] }> {
  const errors = contextReferenceErrors(questions);
  if (errors.length) throw new Error(errors.join(" "));
  const letters = contextLetters(questions);
  const usage = contextUsage(questions);
  const contexts = new Map(questions.filter(isContextQuestion).map(question => [question.id, {
    id: question.id,
    label: letters.get(question.id) ?? "A",
    content: contextContent(question),
    questionNos: usage.get(question.id) ?? [],
  } satisfies PublishedSharedContext]));
  return questions.filter(question => !isContextQuestion(question)).map(question => {
    const context = question.contextRef ? contexts.get(question.contextRef) : undefined;
    return context ? { ...question, sharedContexts: [context] } : question;
  });
}

type LabelledRecord = { kind?: unknown; question_no: unknown };

/** Manager records: each context's letter, by its question number ("21.5" → "A"). */
export function recordContextLetters(records: readonly LabelledRecord[]): Map<string, string> {
  return new Map(records.filter(isContextQuestion)
    .sort((left, right) => Number(left.question_no) - Number(right.question_no))
    .map((record, index) => [String(record.question_no), contextLetter(index)]));
}

/** The one label for a question everywhere in Tools: "Question 22", or "Context A" for a context question. */
export function questionRecordLabel(
  record: LabelledRecord,
  records: readonly LabelledRecord[],
  templates: { question: string; context: string },
): string {
  const letter = isContextQuestion(record) ? recordContextLetters(records).get(String(record.question_no)) : undefined;
  return letter
    ? templates.context.replace("{letter}", letter)
    : templates.question.replace("{number}", String(record.question_no));
}

/** The short marker in lists and tables: "#22", or "A" for a context question. */
export function questionRecordMarker(record: LabelledRecord, records: readonly LabelledRecord[]): string {
  const letter = isContextQuestion(record) ? recordContextLetters(records).get(String(record.question_no)) : undefined;
  return letter ?? `#${record.question_no}`;
}

/** The `?question=` value in a Tools route: "22", or the context's letter ("A") for a context question. */
export function questionRouteKey(record: LabelledRecord, records: readonly LabelledRecord[]): string {
  return (isContextQuestion(record) ? recordContextLetters(records).get(String(record.question_no)) : undefined)
    ?? String(record.question_no);
}

/**
 * Finds the record a `?question=` value names. Old links that carry a context's position ("21.5") still work,
 * and so do links that carry the question file's id ("q10", "ctx-tea"), given each id's order in the quiz.
 */
export function findQuestionIndexByRouteKey(
  records: readonly LabelledRecord[],
  key: string,
  storedQuestions: ReadonlyArray<{ id: string; order: number }> = [],
): number {
  const index = records.findIndex(record => questionRouteKey(record, records).toUpperCase() === key.toUpperCase());
  if (index >= 0) return index;
  const stored = storedQuestions.find(question => question.id.toLowerCase() === key.toLowerCase());
  const number = stored ? String(stored.order + 1) : /^q\d+$/i.test(key) ? String(Number(key.slice(1))) : key;
  return records.findIndex(record => String(record.question_no) === number);
}
