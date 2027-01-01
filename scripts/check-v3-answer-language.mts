/**
 * Checks that every saved typed answer is valid in the answer language: one value for each box, so no "12 and 15" or
 * "a) 7 (a); b) 45 (b)". With --write it stores an answer in its valid form where the meaning is certain, and marks the
 * others for review with the question feedback of Tools ("Wrong answer" and a note). An answer's values never change.
 * Checks unless --write is given; --write needs quiz folders. Without folders it covers all of content-v3, leaving out
 * "(BACKUP)" folders unless --backups is given. --report saves every finding as JSON, --list prints them.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { v3ContentRoute } from '../src/features/topics/domain/content-v3-folders.js';
import { checkAnswerLanguage, marksValuesRight, type AnswerLanguageResult } from '../src/features/quiz-editor/domain/answer-language.js';
import type { AnswerQuestion } from '../src/features/quiz-editor/domain/answer-writing.js';

type Json = Record<string, unknown>;
type Finding = { file: string; route: string; action: 'fixed' | 'fixable' | 'review'; problem: string; reason: string; status: string; reviewed: boolean; before: unknown; after?: unknown };
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const { values: options, positionals } = parseArgs({ allowPositionals: true, options: {
  write: { type: 'boolean' }, backups: { type: 'boolean' }, list: { type: 'boolean' }, report: { type: 'string' },
} });
if (options.write && !positionals.length) throw new Error('--write needs the quiz folders to change.');

const NOTE = 'Answer language:';
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-answer-language-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const findings: Finding[] = [];
const errors: string[] = [];
let questions = 0;

async function quizFolders(directory: string): Promise<string[]> {
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory() && (options.backups || !entry.name.includes('BACKUP')));
  if (entries.some(entry => entry.name === 'questions')) return [directory];
  return (await Promise.all(entries.map(entry => quizFolders(path.join(directory, entry.name))))).flat();
}

const readJson = async (file: string) => JSON.parse(await fs.readFile(file, 'utf8')) as Json;
const isTopic = (directory: string) => Promise.any(['manifest.json', 'topic.json'].map(name => fs.access(path.join(directory, name)))).then(() => true, () => false);

/** The Tools route of a quiz: its topic's folders, then `quizzes/<quiz ID>`. The topic is the nearest folder above with a manifest. */
async function quizRoute(folder: string): Promise<string> {
  let topic = path.dirname(folder);
  while (topic.startsWith(content) && !await isTopic(topic)) topic = path.dirname(topic);
  const manifest = await readJson(path.join(folder, 'manifest.json')).then(({ fields }) => fields as Json, () => readJson(path.join(folder, 'quiz.json')));
  return `${v3ContentRoute('/v2/topics/content-v3', path.relative(content, topic))}/quizzes/${encodeURIComponent(String(manifest.id))}`;
}
const quizRoutes = new Map<string, Promise<string>>();

/** The values a student enters for a fixed answer, in the order of its boxes. */
function enteredValues({ correct }: Json): string[] {
  return (Array.isArray(correct) ? correct : correct && typeof correct === 'object' ? Object.values(correct) : [correct]).map(String);
}

/** Dynamic code builds its own answer, so a changed Static answer would no longer match it. */
function decide(question: Json, asked: AnswerQuestion, result: AnswerLanguageResult): AnswerLanguageResult {
  if (!result.fixed) return result;
  const { fixed: _fixed, ...rest } = result;
  if (question.dynamic && !result.sameForStudent) return { ...rest, reason: `${result.reason} The Dynamic code has to change with it.` };
  if (!marksValuesRight(asked, result.fixed, enteredValues(result.fixed))) return { ...rest, reason: `${result.reason} The separated values are not marked right.` };
  return result;
}

const reviewed = (question: Json) => question.status === 'reviewed' || (question.reviewStages as Json | undefined)?.static === true;

/** The note stays beside any other feedback, and a second run replaces it. */
function withReviewNote(question: Json, reason: string): Json {
  const feedback = question.feedback as { issues?: string[]; note?: string } | undefined;
  const other = (feedback?.note ?? '').split('\n').filter(line => line && !line.startsWith(NOTE));
  const note = [...other, `${NOTE} ${reason.replace(/\s*\n\s*/g, ' / ')}`].join('\n');
  if (feedback?.note === note && feedback.issues?.includes('wrong-answer')) return question;
  return { ...question, feedback: { issues: [...new Set([...(feedback?.issues ?? []), 'wrong-answer'])], note, updatedAt: new Date().toISOString() } };
}

/** A new kind of input needs another look; the same inputs stored in another form do not. */
function withAnswer(question: Json, result: AnswerLanguageResult): Json {
  const next: Json = { ...question, answer: result.fixed };
  if (result.sameForStudent || !reviewed(question)) return next;
  return { ...next, status: 'pending', reviewStages: { ...(question.reviewStages as Json | undefined), static: false } };
}

async function save(file: string, label: string, bytes: string, next: Json) {
  const copy = path.join(backup, label);
  await fs.mkdir(path.dirname(copy), { recursive: true });
  await fs.writeFile(copy, bytes, { flag: 'wx' });
  if (await fs.readFile(file, 'utf8') !== bytes) throw new Error('The question was edited during the check; run again.');
  await fs.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
  await fs.rename(`${file}.tmp`, file);
}

async function checkQuestion(file: string) {
  const label = path.relative(content, file);
  try {
    const bytes = await fs.readFile(file, 'utf8');
    const question = JSON.parse(bytes) as Json;
    if (question.type !== 'competition-question') return;
    questions += 1;
    const text = question.text as Json | undefined;
    const asked = { text_en: text?.en, text_vn: text?.vi, answer: question.answer } as AnswerQuestion;
    const found = checkAnswerLanguage(asked);
    if (!found) return;
    const result = decide(question, asked, found);
    const before = (question.answer as Json | undefined)?.correct;
    if (options.write) {
      const next = result.fixed ? withAnswer(question, result) : withReviewNote(question, result.reason);
      if (next !== question) await save(file, label, bytes, next);
    }
    const folder = path.dirname(path.dirname(file));
    if (!quizRoutes.has(folder)) quizRoutes.set(folder, quizRoute(folder));
    findings.push({
      file: label, route: `${await quizRoutes.get(folder)}?tab=static&question=${Number(question.order) + 1}`,
      action: result.fixed ? options.write ? 'fixed' : 'fixable' : 'review', problem: result.problem, reason: result.reason,
      status: String(question.status ?? 'pending'), reviewed: reviewed(question), before, ...(result.fixed ? { after: result.fixed } : {}),
    });
  } catch (error) { errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
}

const folders = (await Promise.all((positionals.length ? positionals : [content]).map(folder => quizFolders(path.resolve(folder))))).flat();
const files = (await Promise.all(folders.map(async folder => (await fs.readdir(path.join(folder, 'questions')))
  .filter(name => name.endsWith('.json')).map(name => path.join(folder, 'questions', name))))).flat();
await Promise.all(Array.from({ length: 32 }, async () => {
  for (let file = files.pop(); file; file = files.pop()) await checkQuestion(file);
}));
findings.sort((left, right) => left.route.localeCompare(right.route, undefined, { numeric: true }));

const counts: Record<string, Record<string, number>> = {};
for (const { file, action, problem } of findings) {
  const contest = counts[file.split(path.sep)[0]!] ??= {};
  contest[`${action}: ${problem}`] = (contest[`${action}: ${problem}`] ?? 0) + 1;
}
const changed = options.write && findings.length > 0;
console.log(JSON.stringify({ mode: options.write ? 'write' : 'check', quizzes: folders.length, questions, findings: findings.length, counts, errors, ...(changed ? { backup } : {}) }, null, 2));
if (options.report) await fs.writeFile(path.resolve(options.report), JSON.stringify(findings, null, 2));
if (options.list) for (const { action, route, before, after, reason } of findings) console.log(`\n${action} ${route}\n  ${JSON.stringify(before)}${after ? `\n  → ${JSON.stringify(after)}` : ''}\n  ${reason}`);
if (errors.length) process.exitCode = 1;
