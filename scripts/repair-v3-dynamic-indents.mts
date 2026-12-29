/**
 * Puts back the leading spaces that older "Reset code" runs dropped from Dynamic text (see fmtTemplateLiteral in Logics).
 * Static is never changed. A field is repaired only when missing spaces are its only difference with Static and the
 * repaired code renders Static exactly; every other difference is listed. Checks unless --write is given.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { normalizeQuestionText } from '@tnp/getgo-logics/quiz-builder';
import { questionService, type RuntimeQuestion } from '../src/features/quiz-editor/components/question-service.js';
import { missingIndents, restoreTemplateIndents } from '../src/features/quiz-editor/domain/dynamic-indent-repair.js';
import { questionHasDynamicParams } from '../src/features/quiz-editor/domain/question-dynamics.js';
import type { CompetitionQuestionV2 } from '../src/features/topics/domain/content-v2.js';

type Dynamic = NonNullable<CompetitionQuestionV2['dynamic']>;
const log = console.log.bind(console);
console.log = console.debug = console.info = () => {};
const text = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.join('\n') : '';
const flat = (value: unknown): unknown => typeof value === 'string' ? value.replace(/\n[ \t]+/g, '\n')
  : Array.isArray(value) ? value.map(flat)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, flat(item)])) : value;

async function render(question: CompetitionQuestionV2, dynamic: Dynamic, sharedCode: string, seed?: number): Promise<RuntimeQuestion> {
  const random = Math.random;
  let state = seed ?? 0;
  if (seed !== undefined) Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000;
  try {
    return (await questionService.generateDynamic({ question_no: question.order + 1, advancedDynamic: dynamic }, seed === undefined, sharedCode)).question;
  } finally { Math.random = random; }
}

function fields(question: CompetitionQuestionV2, rendered: RuntimeQuestion) {
  const explanation = rendered.explanation as { en?: unknown; vi?: unknown } | undefined;
  return [
    { source: 'questionGeneratorTs', name: 'text_en', expected: normalizeQuestionText(text(question.text.en)), actual: text(rendered.text_en) },
    { source: 'questionGeneratorTs', name: 'text_vn', expected: normalizeQuestionText(text(question.text.vi)), actual: text(rendered.text_vn) },
    { source: 'explanationGeneratorTs', name: 'en', expected: text(question.explanation?.en), actual: text(explanation?.en) },
    { source: 'explanationGeneratorTs', name: 'vi', expected: text(question.explanation?.vi), actual: text(explanation?.vi) },
  ] as const;
}

async function plan(question: CompetitionQuestionV2, sharedCode: string) {
  const original = question.dynamic!;
  const left: string[] = [];
  const repaired: string[] = [];
  let next = original;
  for (const field of fields(question, await render(question, original, sharedCode))) {
    if (field.expected === field.actual) continue;
    const missing = missingIndents(field.expected, field.actual);
    if (!missing) { left.push(`${field.name}: ${flat(field.expected) === flat(field.actual) ? 'other spacing' : 'different text'}`); continue; }
    const source = restoreTemplateIndents(next[field.source] ?? '', field.name, missing, field.actual.split('\n').length);
    const candidate = source === undefined ? undefined : { ...next, [field.source]: source };
    const result = candidate && fields(question, await render(question, candidate, sharedCode)).find(item => item.name === field.name)!;
    if (!candidate || result?.actual !== field.expected) { left.push(`${field.name}: missing spaces, but the code is built in a way that needs a manual edit`); continue; }
    next = candidate;
    repaired.push(field.name);
  }
  if (!repaired.length) return { left, repaired };
  // The random versions must keep the same wording, answer and values: only leading spaces may change.
  if (questionHasDynamicParams(original)) for (let seed = 1; seed <= 10; seed += 1) {
    const sample = seed * 0x9e3779b1;
    if (!equal(flat(await render(question, original, sharedCode, sample)), flat(await render(question, next, sharedCode, sample))))
      throw new Error('A random version changed beyond leading spaces.');
  }
  const { compiledJs } = await questionService.buildDynamic({ question_no: question.order + 1, advancedDynamic: next });
  return { left, repaired, dynamic: { ...next, compiledJs } };
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' } } });
if (!positionals.length) throw new Error('Usage: npm run repair:v3-dynamic-indents -- [--write] <quiz folder>...');
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-dynamic-indents-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const report = { mode: values.write ? 'write' : 'check', checked: 0, repaired: [] as string[], left: [] as string[], errors: [] as string[], backup: undefined as string | undefined };
for (const folder of positionals) {
  const directory = path.resolve(folder);
  // A quiz keeps its settings in manifest.json, or in quiz.json when it was imported before manifests existed.
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8')
    .catch(() => fs.readFile(path.join(directory, 'quiz.json'), 'utf8'))) as { sharedCode?: string };
  const names = (await fs.readdir(path.join(directory, 'questions'))).filter(name => /^q\d+\.json$/.test(name));
  for (const name of names.sort((a, b) => Number(a.slice(1, -5)) - Number(b.slice(1, -5)))) {
    const file = path.join(directory, 'questions', name);
    const label = `${path.basename(directory)} ${name.slice(0, -5)}`;
    try {
      const bytes = await fs.readFile(file, 'utf8');
      const question = JSON.parse(bytes) as CompetitionQuestionV2;
      if (question.type !== 'competition-question' || !question.dynamic) continue;
      report.checked += 1;
      const result = await plan(question, manifest.sharedCode ?? '');
      if (result.left.length) report.left.push(`${label} ${result.left.join('; ')}`);
      if (!result.dynamic) continue;
      if (values.write) {
        const copy = path.join(backup, path.relative(content, file));
        await fs.mkdir(path.dirname(copy), { recursive: true });
        await fs.writeFile(copy, bytes, { flag: 'wx' });
        report.backup = backup;
        if (await fs.readFile(file, 'utf8') !== bytes) throw new Error('The question was edited during the check; run again.');
        await fs.writeFile(`${file}.tmp`, JSON.stringify({ ...question, dynamic: result.dynamic }, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
        await fs.rename(`${file}.tmp`, file);
      }
      report.repaired.push(`${label} ${result.repaired.join(', ')}`);
    } catch (error) { report.errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
  }
}
log(JSON.stringify(report, null, 2));
if (report.errors.length) process.exitCode = 1;
