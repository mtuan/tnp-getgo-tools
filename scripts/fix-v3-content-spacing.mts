/**
 * Finds uneven spacing in question content (lists, operators, punctuation) and fixes it in Static and Dynamic together.
 * Only spaces change. A Dynamic edit is kept only when its original version renders exactly the fixed text and ten random
 * versions differ from before by nothing but spaces; when Dynamic cannot follow, Static keeps its spacing too.
 * Checks unless --write is given. Without folders it covers all of content-v3, leaving out "(BACKUP)" folders.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { questionService, type RuntimeQuestion } from '../src/features/quiz-editor/components/question-service.js';
import { contentSpacing, respaceGenerator, type SpacedContent } from '../src/features/quiz-editor/domain/content-spacing.js';
import type { CompetitionQuestionV2 } from '../src/features/topics/domain/content-v2.js';

type Dynamic = NonNullable<CompetitionQuestionV2['dynamic']>;
type Json = Record<string, unknown>;
const log = console.log.bind(console);
console.log = console.debug = console.info = () => {};
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const joined = (value: unknown): unknown => Array.isArray(value) ? value.join('\n') : value;
const tight = (value: unknown): unknown => typeof value === 'string' ? value.replace(/\s+/g, '')
  : Array.isArray(value) ? value.map(tight)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, tight(item)])) : value;

const readable = (question: RuntimeQuestion): SpacedContent => {
  const explanation = question.explanation as { en?: unknown; vi?: unknown } | undefined;
  return {
    text: { en: joined(question.text_en), vi: joined(question.text_vn) },
    explanation: { en: joined(explanation?.en), vi: joined(explanation?.vi) },
    answer: question.answer as SpacedContent['answer'],
  };
};

/** Every field that a person reads, by the names that `contentSpacing` uses. */
function fieldsOf(value: SpacedContent): Map<string, unknown> {
  return new Map<string, unknown>([
    ['text.en', value.text?.en], ['text.vi', value.text?.vi], ['explanation.en', value.explanation?.en], ['explanation.vi', value.explanation?.vi],
    ...Object.entries(value.answer?.choices ?? {}).map(([key, choice]): [string, unknown] => [`choices.${key}`, choice]),
  ]);
}

/** A random version without its readable texts: the answer, its type and every value must stay exactly the same. */
function values(question: RuntimeQuestion): Json {
  const { text_en: _en, text_vn: _vn, explanation: _explanation, answer, ...rest } = question as unknown as Json;
  const { choices: _choices, ...grading } = (answer ?? {}) as Json;
  return { ...rest, answer: grading };
}

async function render(question: CompetitionQuestionV2, dynamic: Dynamic, sharedCode: string, seed?: number): Promise<RuntimeQuestion> {
  const random = Math.random;
  let state = seed ?? 0;
  if (seed !== undefined) Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
  try {
    return (await questionService.generateDynamic({ question_no: question.order + 1, advancedDynamic: dynamic }, seed === undefined, sharedCode)).question;
  } finally { Math.random = random; }
}

async function sameVersions(question: CompetitionQuestionV2, before: Dynamic, after: Dynamic, sharedCode: string): Promise<boolean> {
  for (let index = 1; index <= 10; index += 1) {
    const seed = index * 0x9e3779b1;
    const [old, next] = [await render(question, before, sharedCode, seed), await render(question, after, sharedCode, seed)];
    if (!equal(values(old), values(next)) || !equal(tight(Object.fromEntries(fieldsOf(readable(old)))), tight(Object.fromEntries(fieldsOf(readable(next)))))) return false;
  }
  return true;
}

const GROUPS = [['questionGeneratorTs'], ['explanationGeneratorTs'], ['paramsGeneratorTs', 'originParamsTs']] as const;

/** The Dynamic edit that brings the most fields to `target` and leaves every other field as it was. */
async function fixDynamic(question: CompetitionQuestionV2, original: Dynamic, sharedCode: string, before: Map<string, unknown>, target: Map<string, string>, listPairs: Set<string>) {
  let best: { dynamic: Dynamic; fixed: Set<string> } | undefined;
  const tried = new Set<string>();
  for (const mask of [7, 3, 1, 2, 4, 5, 6]) for (const joins of [false, true]) {
    const next = { ...original };
    GROUPS.forEach((names, index) => {
      if (mask & (1 << index)) for (const name of names) if (typeof next[name] === 'string') next[name] = respaceGenerator(next[name]!, listPairs, joins);
    });
    const key = JSON.stringify(GROUPS.flat().map(name => next[name]));
    if (tried.has(key) || equal(next, original)) continue;
    tried.add(key);
    try {
      const after = fieldsOf(readable(await render(question, next, sharedCode)));
      const fixed = new Set([...target.keys()].filter(field => after.get(field) === target.get(field)));
      const clean = [...after].every(([field, value]) => fixed.has(field) || equal(value, before.get(field)));
      if (!clean || after.size !== before.size || fixed.size <= (best?.fixed.size ?? 0) || !await sameVersions(question, original, next, sharedCode)) continue;
      best = { dynamic: next, fixed };
      if (fixed.size === target.size) break;
    } catch { /* This edit does not run; try the next one. */ }
  }
  if (!best) return undefined;
  const { compiledJs } = await questionService.buildDynamic({ question_no: question.order + 1, advancedDynamic: best.dynamic });
  return { fixed: best.fixed, dynamic: { ...best.dynamic, compiledJs } };
}

interface Plan { next?: CompetitionQuestionV2; changed: string[]; left: string[]; unclear: string[] }

async function plan(question: CompetitionQuestionV2, sharedCode: string): Promise<Plan> {
  const fixed = contentSpacing(question as SpacedContent);
  const result: Plan = { changed: [], left: [], unclear: fixed.unclear };
  const apply = new Map(fixed.changes);
  let dynamic = question.dynamic;
  if (dynamic) {
    const rendered = readable(await render(question, dynamic, sharedCode));
    const before = fieldsOf(rendered);
    const wanted = contentSpacing(rendered);
    // Evidence from either side counts for both, so that they end up the same.
    const target = wanted.changes;
    const statics = fieldsOf(question as SpacedContent);
    for (const [field, value] of fixed.changes) if (!target.has(field) && tight(value) === tight(before.get(field)) && value !== before.get(field)) target.set(field, value);
    if (target.size) {
      const pairs = new Set([...fixed.listPairs, ...wanted.listPairs]);
      const repaired = await fixDynamic(question, dynamic, sharedCode, before, target, pairs);
      if (repaired) dynamic = repaired.dynamic;
      for (const field of target.keys()) {
        if (repaired?.fixed.has(field)) { result.changed.push(`dynamic ${field}`); continue; }
        result.left.push(field);
        // Keep Static equal to Dynamic when Dynamic could not follow.
        if (equal(statics.get(field), before.get(field))) apply.delete(field);
      }
    }
  }
  result.changed.push(...[...apply.keys()].map(field => `static ${field}`));
  if (!result.changed.length) return result;
  const next = structuredClone(question) as CompetitionQuestionV2;
  for (const [field, value] of apply) {
    const [group, key] = [field.slice(0, field.indexOf('.')), field.slice(field.indexOf('.') + 1)];
    const owner = (group === 'choices' ? (next.answer as { choices: Json }).choices : (next as unknown as Json)[group]) as Json;
    owner[key] = value;
  }
  if (dynamic) next.dynamic = dynamic;
  if (!equal(tight({ ...next, dynamic: undefined }), tight({ ...question, dynamic: undefined }))) throw new Error('More than spacing changed.');
  result.next = next;
  return result;
}

async function quizFolders(directory: string): Promise<string[]> {
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory() && !entry.name.includes('BACKUP'));
  if (entries.some(entry => entry.name === 'questions')) return [directory];
  return (await Promise.all(entries.map(entry => quizFolders(path.join(directory, entry.name))))).flat();
}

const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' }, part: { type: 'string' }, report: { type: 'string' } } });
/** `--part 2/6` checks every sixth quiz, so that several processes can share the work. */
const [part = 1, parts = 1] = (options.part ?? '1/1').split('/').map(Number);
const folders = (await Promise.all((positionals.length ? positionals : [content]).map(folder => quizFolders(path.resolve(folder))))).flat().sort()
  .filter((_folder, index) => index % parts === part - 1);
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-content-spacing-${new Date().toISOString().replace(/[:.]/g, '-')}-${part}`);
const report = {
  mode: options.write ? 'write' : 'check', quizzes: folders.length, questions: 0, dynamic: 0, backup: undefined as string | undefined,
  fixed: [] as Array<{ file: string; changed: string[]; before: Json; after: Json }>, left: [] as string[], unclear: [] as string[], errors: [] as string[],
};
const shown = (question: CompetitionQuestionV2): Json => ({ ...Object.fromEntries(fieldsOf(question as SpacedContent)), ...Object.fromEntries(GROUPS.flat().map(name => [name, question.dynamic?.[name]])) });
for (const directory of folders) {
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8')
    .catch(() => fs.readFile(path.join(directory, 'quiz.json'), 'utf8')).catch(() => '{}')) as { sharedCode?: string };
  const names = (await fs.readdir(path.join(directory, 'questions'))).filter(name => /^q\d+\.json$/.test(name));
  for (const name of names.sort((a, b) => Number(a.slice(1, -5)) - Number(b.slice(1, -5)))) {
    const file = path.join(directory, 'questions', name);
    const label = path.relative(content, file);
    try {
      const bytes = await fs.readFile(file, 'utf8');
      const question = JSON.parse(bytes) as CompetitionQuestionV2;
      if (question.type !== 'competition-question') continue;
      report.questions += 1;
      if (question.dynamic) report.dynamic += 1;
      const result = await plan(question, manifest.sharedCode ?? '');
      if (result.left.length) report.left.push(`${label} ${result.left.join(', ')}`);
      report.unclear.push(...result.unclear.map(item => `${label} ${item}`));
      if (!result.next) continue;
      if (options.write) {
        const copy = path.join(backup, label);
        await fs.mkdir(path.dirname(copy), { recursive: true });
        await fs.writeFile(copy, bytes, { flag: 'wx' });
        report.backup = backup;
        if (await fs.readFile(file, 'utf8') !== bytes) throw new Error('The question was edited during the check; run again.');
        await fs.writeFile(`${file}.tmp`, JSON.stringify(result.next, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
        await fs.rename(`${file}.tmp`, file);
      }
      const [before, after] = [shown(question), shown(result.next)];
      const keys = Object.keys(after).filter(key => before[key] !== after[key]);
      report.fixed.push({ file: label, changed: result.changed, before: Object.fromEntries(keys.map(key => [key, before[key]])), after: Object.fromEntries(keys.map(key => [key, after[key]])) });
    } catch (error) { report.errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
  }
}
if (options.report) await fs.writeFile(options.report, JSON.stringify(report, null, 2));
log(JSON.stringify({ ...report, fixed: report.fixed.length, left: report.left.length, unclear: report.unclear.length }, null, 2));
if (report.errors.length) process.exitCode = 1;
