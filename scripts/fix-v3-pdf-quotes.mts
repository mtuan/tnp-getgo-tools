/**
 * Restores the quotes “ ” that a PDF import stored as ‚ and ‛ (‚+‛ becomes “+”), and the … that it stored as < at the end
 * of a sequence, in every saved question. Only these marks change, so review statuses stay. „…” becomes “…” only where the PDF text of that question has ‚…‛, because there it is
 * the same mistake; real German quotes („…“) stay. The PDF text and the history kept with a question are not touched.
 * Checks unless --write is given. Without folders it covers all of content-v3, leaving out "(BACKUP)" folders unless
 * --backups is given. --list prints every change.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { restorePdfQuotesIn } from '../src/shared/domain/pdf-quotes.js';

type Json = Record<string, unknown>;
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const fields = ['category', 'text', 'answer', 'explanation', 'solutions'] as const;
const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' }, backups: { type: 'boolean' }, list: { type: 'boolean' } } });

const mapText = (value: unknown, change: (text: string) => string): unknown => typeof value === 'string' ? change(value)
  : Array.isArray(value) ? value.map(item => mapText(item, change))
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapText(item, change)])) : value;

function fix(question: Json): Json {
  const next = { ...question };
  const wrongInPdf = String((question.sourceContent as Json | undefined)?.rawText ?? '').includes('‛');
  for (const field of fields) {
    if (next[field] === undefined) continue;
    next[field] = restorePdfQuotesIn(next[field]);
    if (wrongInPdf) next[field] = mapText(next[field], text => text.replace(/„([^„“”]*)”/gu, '“$1”'));
  }
  return next;
}

async function quizFolders(directory: string): Promise<string[]> {
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory() && (options.backups || !entry.name.includes('BACKUP')));
  if (entries.some(entry => entry.name === 'questions')) return [directory];
  return (await Promise.all(entries.map(entry => quizFolders(path.join(directory, entry.name))))).flat();
}

const folders = (await Promise.all((positionals.length ? positionals : [content]).map(folder => quizFolders(path.resolve(folder))))).flat().sort();
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-pdf-quotes-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const report = { mode: options.write ? 'write' : 'check', quizzes: folders.length, questions: 0, fixed: 0, reviewed: 0, leftOver: [] as string[], errors: [] as string[], backup: undefined as string | undefined };
const lines: string[] = [];

async function checkQuestion(file: string) {
  const label = path.relative(content, file);
  try {
    const bytes = await fs.readFile(file, 'utf8');
    report.questions += 1;
    if (!/[‚‛„<]/u.test(bytes)) return;
    const question = JSON.parse(bytes) as Json;
    if (question.type !== 'competition-question') return;
    const next = fix(question);
    // A ‛ without its partner, or one inside dynamic code, needs a person.
    if (/‛/u.test(JSON.stringify([...fields.map(field => next[field]), question.dynamic]))) report.leftOver.push(label);
    if (equal(next, question)) return;
    if (options.write) {
      const copy = path.join(backup, label);
      await fs.mkdir(path.dirname(copy), { recursive: true });
      await fs.writeFile(copy, bytes, { flag: 'wx' });
      report.backup = backup;
      if (await fs.readFile(file, 'utf8') !== bytes) throw new Error('The question was edited during the check; run again.');
      await fs.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
      await fs.rename(`${file}.tmp`, file);
    }
    report.fixed += 1;
    if (question.status === 'reviewed') report.reviewed += 1;
    lines.push(label);
    for (const field of fields) if (!equal(next[field], question[field])) lines.push(`  - ${JSON.stringify(question[field])}`, `  + ${JSON.stringify(next[field])}`);
  } catch (error) { report.errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
}

const queue = [...folders];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let directory = queue.shift(); directory; directory = queue.shift())
    for (const name of (await fs.readdir(path.join(directory, 'questions'))).filter(name => name.endsWith('.json')))
      await checkQuestion(path.join(directory, 'questions', name));
}));
console.log(JSON.stringify(report, null, 2));
if (options.list) console.log(lines.join('\n'));
if (report.errors.length) process.exitCode = 1;
