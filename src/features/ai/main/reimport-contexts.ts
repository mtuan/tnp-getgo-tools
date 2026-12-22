import type { CompetitionQuestionV2 } from "../../topics/domain/content-v2.js";
import { contextReadableText, isContextQuestion, orderBefore } from "../../topics/domain/shared-context.js";

export interface ReimportPlan {
  /** Files to write, by ID: replaced questions, new and updated contexts, and contexts that only move. */
  write: Map<string, CompetitionQuestionV2>;
  /** Saved contexts that nothing uses any more. */
  removed: string[];
  /** The new import's context IDs that are saved under another ID. */
  contextIds: Map<string, string>;
  /** Reviewed or skipped questions and contexts that stay as they are. */
  kept: string[];
  notes: string[];
}

const words = (question: CompetitionQuestionV2) => contextReadableText(question).en.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
  .toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function usersOf(questions: Iterable<CompetitionQuestionV2>) {
  const users = new Map<string, Set<string>>();
  for (const { id, contextRef } of questions) if (contextRef) users.set(contextRef, (users.get(contextRef) ?? new Set()).add(id));
  return users;
}

/**
 * Merges a new import into the saved quiz. A context the import finds again updates the saved one under its ID, even
 * when the import named it differently, so a reimport neither duplicates a context nor loses one. Locked questions and
 * contexts (reviewed or skipped) keep their content; a locked context only moves when a question that uses it would
 * come before it.
 */
export function planReimport(saved: readonly CompetitionQuestionV2[], fresh: readonly CompetitionQuestionV2[],
  locked: (question: CompetitionQuestionV2) => boolean, dropLeftovers = false): ReimportPlan {
  const isContext = (question: CompetitionQuestionV2) => isContextQuestion(question as { kind?: unknown });
  const savedQuestions = new Map(saved.filter(question => !isContext(question)).map(question => [question.id, question]));
  const savedContexts = new Map(saved.filter(isContext).map(context => [context.id, context]));
  const freshQuestions = fresh.filter(question => !isContext(question));
  const freshContexts = fresh.filter(isContext);
  const [savedUsers, freshUsers] = [usersOf(savedQuestions.values()), usersOf(freshQuestions)];
  const notes: string[] = [];

  // The same context has mostly the same questions; its words and ID settle close calls.
  const none: ReadonlySet<string> = new Set();
  const pairs = freshContexts.flatMap(context => [...savedContexts.values()].map(old => {
    const [before, after] = [savedUsers.get(old.id) ?? none, freshUsers.get(context.id) ?? none];
    const shared = [...after].filter(id => before.has(id)).length;
    const together = before.size + after.size - shared;
    const score = (together ? shared / together : 0) + (words(context) && words(context) === words(old) ? 0.5 : 0) + (context.id === old.id ? 0.1 : 0);
    return { context, old, score };
  })).filter(pair => pair.score >= 0.5).sort((left, right) => right.score - left.score);
  const matches = new Map<string, string>();
  for (const { context, old } of pairs)
    if (!matches.has(context.id) && ![...matches.values()].includes(old.id)) matches.set(context.id, old.id);
  const matched = new Set(matches.values());

  // An ID of a different saved context is not reused.
  const taken = new Set([...saved, ...fresh].map(question => question.id));
  const contextIds = new Map(freshContexts.map(context => {
    let id = matches.get(context.id) ?? context.id;
    if (!matches.has(context.id) && savedContexts.has(id)) {
      let suffix = 2;
      while (taken.has(`${context.id}-${suffix}`)) suffix++;
      id = `${context.id}-${suffix}`;
      taken.add(id);
    }
    return [context.id, id] as const;
  }));

  const refOf = new Map(freshQuestions.map(question => [question.id, question.contextRef]));
  // The import missed a context when none of its questions got one: keep it rather than lose it.
  const missed = new Set([...savedContexts.keys()].filter(id => !matched.has(id)
    && [...savedUsers.get(id) ?? none].every(user => !refOf.get(user))));
  // A saved link the import left out stays, unless the import divided that context's questions differently.
  const divided = (id: string) => [...savedUsers.get(id) ?? none].some(user => {
    const ref = refOf.get(user);
    return ref && contextIds.get(ref) !== id;
  });
  const write = new Map<string, CompetitionQuestionV2>();
  const final = new Map([...savedQuestions].filter(([id]) => refOf.has(id) || !dropLeftovers));
  const kept: string[] = [];
  for (const question of freshQuestions) {
    const current = savedQuestions.get(question.id);
    if (current && locked(current)) { kept.push(current.id); continue; }
    const { contextRef, ...rest } = question;
    const before = current?.contextRef;
    const ref = contextRef ? contextIds.get(contextRef) : before && (matched.has(before) && !divided(before) || missed.has(before)) ? before : undefined;
    const next = { ...rest, ...(ref ? { contextRef: ref } : {}), ...(current?.aiInstruction ? { aiInstruction: current.aiInstruction } : {}) } as CompetitionQuestionV2;
    write.set(next.id, next);
    final.set(next.id, next);
  }

  const contexts = new Map<string, CompetitionQuestionV2>();
  const used = usersOf(final.values());
  for (const context of freshContexts) {
    const id = contextIds.get(context.id)!;
    const old = matches.has(context.id) ? savedContexts.get(id) : undefined;
    if (old && locked(old)) continue;
    if (!used.has(id)) {
      const names = [...freshUsers.get(context.id) ?? none];
      if (names.length) notes.push(`The PDF shares a context (${context.id}) between ${names.join(", ")}, but these reviewed questions were left as they are.`);
      continue;
    }
    contexts.set(id, { ...context, id });
  }
  for (const [id, context] of savedContexts) {
    if (contexts.has(id)) continue;
    if (locked(context)) kept.push(id);
    if (locked(context) || used.has(id)) contexts.set(id, context);
    if (missed.has(id) && used.has(id)) notes.push(`The new import did not find context ${id}; it was kept with its questions.`);
    else if (locked(context) && !used.has(id)) notes.push(`No question uses the reviewed context ${id} any more.`);
    if (locked(context) && !context.assets.length && context.text.en)
      notes.push(`The reviewed context ${id} stays as text. Use Fix › Fix context questions to show it as printed.`);
  }

  const orders = new Set<number>();
  for (const context of [...contexts.values()].sort((left, right) => left.order - right.order)) {
    const first = Math.min(...[...used.get(context.id) ?? none].map(id => final.get(id)!.order));
    const order = Number.isFinite(first) && (context.order >= first || orders.has(context.order))
      ? orderBefore(Math.min(first, Math.floor(context.order) + 1), orders) : context.order;
    orders.add(order);
    const next = order === context.order ? context : { ...context, order };
    if (next !== savedContexts.get(context.id)) write.set(context.id, next);
  }
  return { write, removed: [...savedContexts.keys()].filter(id => !contexts.has(id)), contextIds, kept, notes };
}
