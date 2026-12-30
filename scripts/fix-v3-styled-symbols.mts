/**
 * Replaces styled maths characters (𝑨, 𝟕) by normal ones in every saved question, Static and Dynamic together, and
 * removes dynamic code that builds them, such as `String.fromCodePoint(0x1d7ce + digit)`. Review statuses stay, since only
 * the character style changes. A Dynamic edit is kept only when the original version and twenty random versions show the
 * same as before apart from the style; otherwise the question is reported and stays as it is.
 * Checks unless --write is given. Without folders it covers all of content-v3, leaving out "(BACKUP)" folders unless
 * --backups is given. `--skip quiz/q12,quiz/q13` leaves out questions that a running job is working on.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { questionService } from '../src/features/quiz-editor/components/question-service.js';
import type { CompetitionQuestionV2 } from '../src/features/topics/domain/content-v2.js';
import { hasStyledMathSymbols, plainMathSymbolsIn, withoutStyledMathCode } from '../src/shared/domain/styled-math-symbols.js';

type Dynamic = NonNullable<CompetitionQuestionV2['dynamic']>;
const log = console.log.bind(console);
console.log = console.debug = console.info = () => {};
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const codeFields = ['paramsGeneratorTs', 'questionGeneratorTs', 'originParamsTs', 'explanationGeneratorTs'] as const;
const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' }, backups: { type: 'boolean' }, skip: { type: 'string' }, list: { type: 'boolean' } } });

async function render(question: CompetitionQuestionV2, dynamic: Dynamic, sharedCode: string, seed?: number) {
  const random = Math.random;
  let state = seed ?? 0;
  if (seed !== undefined) Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
  try {
    return (await questionService.generateDynamic({ question_no: question.order + 1, advancedDynamic: dynamic }, seed === undefined, sharedCode)).question;
  } finally { Math.random = random; }
}

const staticFields = ['category', 'text', 'answer', 'explanation', 'solutions'] as const;
const codeOf = (question: CompetitionQuestionV2) => codeFields.map(field => question.dynamic?.[field]).filter((source): source is string => typeof source === 'string');

async function fix(question: CompetitionQuestionV2, sharedCode: string): Promise<CompetitionQuestionV2> {
  const next = { ...question } as Record<string, unknown>;
  for (const field of staticFields) if (next[field] !== undefined) next[field] = plainMathSymbolsIn(next[field]);
  const original = question.dynamic;
  if (!original || !codeOf(question).some(source => withoutStyledMathCode(source) !== source)) return next as unknown as CompetitionQuestionV2;
  const dynamic = { ...original };
  for (const field of codeFields) if (typeof dynamic[field] === 'string') dynamic[field] = withoutStyledMathCode(dynamic[field]!);
  for (let version = 0; version <= 20; version += 1) {
    const seed = version ? version * 0x9e3779b1 : undefined;
    const [before, after] = [await render(question, original, sharedCode, seed), await render(question, dynamic, sharedCode, seed)];
    if (!equal(plainMathSymbolsIn(before), after)) throw new Error(`${version ? `Random version ${version}` : 'The original version'} shows something else without the styled characters.`);
  }
  const { compiledJs } = await questionService.buildDynamic({ question_no: question.order + 1, advancedDynamic: dynamic });
  return { ...next, dynamic: { ...dynamic, compiledJs } } as unknown as CompetitionQuestionV2;
}

async function quizFolders(directory: string): Promise<string[]> {
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory() && (options.backups || !entry.name.includes('BACKUP')));
  if (entries.some(entry => entry.name === 'questions')) return [directory];
  return (await Promise.all(entries.map(entry => quizFolders(path.join(directory, entry.name))))).flat();
}

const folders = (await Promise.all((positionals.length ? positionals : [content]).map(folder => quizFolders(path.resolve(folder))))).flat().sort();
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-styled-symbols-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const report = { mode: options.write ? 'write' : 'check', quizzes: folders.length, questions: 0, static: 0, dynamic: 0, reviewed: 0, fixed: [] as string[], skipped: [] as string[], errors: [] as string[], backup: undefined as string | undefined };

async function checkQuiz(directory: string) {
  const names = (await fs.readdir(path.join(directory, 'questions'))).filter(name => name.endsWith('.json'));
  for (const name of names) {
    const file = path.join(directory, 'questions', name), label = path.relative(content, file);
    const bytes = await fs.readFile(file, 'utf8');
    report.questions += 1;
    const question = JSON.parse(bytes) as CompetitionQuestionV2;
    if (question.type !== 'competition-question') continue;
    if (!staticFields.some(field => hasStyledMathSymbols((question as unknown as Record<string, unknown>)[field])) && !codeOf(question).some(source => withoutStyledMathCode(source) !== source)) continue;
    if (skip.has(`${path.basename(directory)}/${name.slice(0, -5)}`)) report.skipped.push(label);
    else found.push({ directory, file, label, bytes, question });
  }
}
const skip = new Set((options.skip ?? '').split(',').filter(Boolean));
const found: Array<{ directory: string; file: string; label: string; bytes: string; question: CompetitionQuestionV2 }> = [];
const queue = [...folders];
await Promise.all(Array.from({ length: 8 }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await checkQuiz(next); }));
// One at a time: the check replaces Math.random while it renders.
for (const { directory, file, label, bytes, question } of found) {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8')
      .catch(() => fs.readFile(path.join(directory, 'quiz.json'), 'utf8')).catch(() => '{}')) as { sharedCode?: string };
    const next = await fix(question, manifest.sharedCode ?? '');
    if (options.write) {
      const copy = path.join(backup, label);
      await fs.mkdir(path.dirname(copy), { recursive: true });
      await fs.writeFile(copy, bytes, { flag: 'wx' });
      report.backup = backup;
      if (await fs.readFile(file, 'utf8') !== bytes) throw new Error('The question was edited during the check; run again.');
      await fs.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
      await fs.rename(`${file}.tmp`, file);
    }
    if (staticFields.some(field => !equal((next as unknown as Record<string, unknown>)[field], (question as unknown as Record<string, unknown>)[field]))) report.static += 1;
    if (!equal(next.dynamic, question.dynamic)) report.dynamic += 1;
    if (question.status === 'reviewed') report.reviewed += 1;
    report.fixed.push(label);
  } catch (error) { report.errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
}
log(JSON.stringify({ ...report, fixed: report.fixed.length }, null, 2));
if (options.list) log(report.fixed.join('\n'));
if (report.errors.length) process.exitCode = 1;
