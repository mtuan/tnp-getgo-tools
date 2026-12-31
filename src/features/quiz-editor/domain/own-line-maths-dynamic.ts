import type { ContestQuizQuestionRecord } from "../../../shared/domain/models.js";
import { questionService, type RuntimeQuestion } from "../components/question-service.js";
import { ownLineBreaksOf, ownLineText, withoutMathsEndings, type OwnLineBreak } from "./own-line-maths.js";
import { contentValuesEqual } from "./question-comparison.js";

type Dynamic = NonNullable<ContestQuizQuestionRecord["advancedDynamic"]>;
const joined = (value: unknown) => Array.isArray(value) ? value.join('\n') : value;
const tight = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null), (_key, item) => typeof item === 'string' ? item.replace(/\s+/g, '') : item);

async function render(record: ContestQuizQuestionRecord, sharedCode: string, seed?: number): Promise<RuntimeQuestion> {
  const random = Math.random;
  let state = seed ?? 0;
  if (seed !== undefined) Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
  try {
    return (await questionService.generateDynamic(record, seed === undefined, sharedCode)).question;
  } finally { Math.random = random; }
}

const texts = (question: RuntimeQuestion) => ({ en: joined(question.text_en), vi: joined(question.text_vn) });
const moved = (value: unknown, language: 'en' | 'vi') => typeof value === 'string' ? ownLineText(value, language) : value;
/** The question as it should look, without spaces: two versions that agree here differ only in what this file changes. */
const comparable = (question: RuntimeQuestion) => {
  const { en, vi } = texts(question);
  return tight({ ...question, text_en: moved(en, 'en'), text_vn: moved(vi, 'vi') });
};

/** Drops the "." after maths on its own line: tries each one that ends a line of the source, keeps it only when just that changed. */
async function withoutSourceEndings(source: string, shown: (source: string) => Promise<{ en: unknown; vi: unknown }>): Promise<string> {
  const strip = (value: unknown) => typeof value === 'string' ? withoutMathsEndings(value) : value;
  let current = source, now = await shown(source);
  const ends = [...source.matchAll(/[.,;](?=\$?[ \t]*(?:\n|`|"|'|\\n))/g)].map(match => match.index).reverse();
  for (const at of ends) {
    if (strip(now.en) === now.en && strip(now.vi) === now.vi) break;
    const next = current.slice(0, at) + current.slice(at + 1);
    const after = await shown(next).catch(() => undefined);
    if (!after || (after.en === now.en && after.vi === now.vi)) continue;
    if (strip(after.en) === strip(now.en) && strip(after.vi) === strip(now.vi)) { current = next; now = after; }
  }
  return current;
}

/** Replaces the space between `before` and `after` in the source, trying more and more of the words around it. */
function breakSource(source: string, words: string, side: 'after' | 'before', newline: (at: number) => string): string | undefined {
  const parts = words.split(' ');
  for (let count = parts.length; count > 0; count -= 1) {
    const piece = side === 'after' ? `${parts.slice(-count).join(' ')} ` : ` ${parts.slice(0, count).join(' ')}`;
    const at = source.indexOf(piece);
    if (at < 0 || source.indexOf(piece, at + 1) >= 0) continue;
    const space = side === 'after' ? at + piece.length - 1 : at;
    return source.slice(0, space) + newline(space) + source.slice(space + 1);
  }
  return undefined;
}

/** Candidate generators: a real line break with the indent of its line, a block template, or an escaped line break. */
function* generators(source: string, breaks: OwnLineBreak[]): Generator<string> {
  const indentAt = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at) + 1))![0];
  const styles: Array<[(text: string) => string, (text: string) => (at: number) => string]> = [
    [text => text, text => at => `\n${indentAt(text, at)}`],
    [text => text.replace(/^([ \t]*)(text_(?:en|vn): QB\.(?:fmt|md)`)([^`\n]+)`(,?)$/gm, '$1$2\n$1  $3\n$1`$4'), text => at => `\n${indentAt(text, at)}`],
    [text => text, () => () => '\\n'],
  ];
  for (const [prepare, newline] of styles) {
    let next: string | undefined = prepare(source);
    for (const { lead, tail } of breaks) {
      if (next) next = breakSource(next, lead.replaceAll('\\', '\\\\'), 'after', newline(next));
      if (next && tail) next = breakSource(next, tail.replaceAll('\\', '\\\\'), 'before', newline(next));
    }
    if (next) yield next;
  }
}

/**
 * The generator with the maths of its question on a line of its own. The edit is kept only when the original version shows
 * exactly the new text and ten random versions differ from before by nothing but spaces and that ending; `left` means that none did.
 */
export async function ownLineDynamic(record: ContestQuizQuestionRecord, sharedCode: string): Promise<{ dynamic?: Dynamic; left?: boolean }> {
  const dynamic = record.advancedDynamic;
  if (!dynamic) return {};
  const original = await render(record, sharedCode);
  const before = texts(original);
  const breaks = ownLineBreaksOf(before);
  const target = { en: moved(before.en, 'en'), vi: moved(before.vi, 'vi') };
  if (target.en === before.en && target.vi === before.vi) return {};
  const { compiledJs: _compiled, ...code } = dynamic;
  const withSource = (questionGeneratorTs: string) => ({ ...record, advancedDynamic: { ...code, questionGeneratorTs } });
  for (const broken of generators(dynamic.questionGeneratorTs ?? '', [...breaks.en, ...breaks.vi])) {
    try {
      const next = withSource(await withoutSourceEndings(broken, async source => texts(await render(withSource(source), sharedCode))));
      const after = await render(next, sharedCode);
      if (texts(after).en !== target.en || texts(after).vi !== target.vi) continue;
      let same = contentValuesEqual(comparable(original), comparable(after));
      for (let index = 1; same && index <= 10; index += 1) {
        const seed = index * 0x9e3779b1;
        same = contentValuesEqual(comparable(await render(record, sharedCode, seed)), comparable(await render(next, sharedCode, seed)));
      }
      if (!same) continue;
      return { dynamic: next.advancedDynamic };
    } catch { /* This edit does not run; try the next one. */ }
  }
  return { left: true };
}
