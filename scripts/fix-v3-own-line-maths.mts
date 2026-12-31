/**
 * Finds expressions and number sequences that share a line with their sentence, and puts them on a line of their own,
 * so that they do not wrap in the middle on a small phone. Only spaces become line breaks, and the "." or "," after maths
 * on its own line goes away (a "?" stays), in Static and Dynamic together:
 * a Dynamic edit is kept only when its original version shows exactly the new text and ten random versions differ from
 * before by nothing else. When Dynamic cannot follow, the question stays as it was and is reported.
 * Checks unless --write is given. Without folders it covers all of content-v3, leaving out "(BACKUP)" folders.
 * `--skip IKMC` leaves out a folder that a job is writing.
 */
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { questionService } from '../src/features/quiz-editor/components/question-service.js';
import { ownLineDynamic } from '../src/features/quiz-editor/domain/own-line-maths-dynamic.js';
import { ownLineText } from '../src/features/quiz-editor/domain/own-line-maths.js';
import type { CompetitionQuestionV2 } from '../src/features/topics/domain/content-v2.js';
import { invalidateQuizPublished } from '../src/features/topics/repository/content-v2-repository.js';

const log = console.log.bind(console);
console.log = console.debug = console.info = () => {};
const content = fileURLToPath(new URL('../../tnp-getgo-quizzes/content-v3/', import.meta.url));
const tight = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null), (_key, item) => typeof item === 'string' ? item.replace(/\s+/g, '') : item);

const bare = (text: unknown) => JSON.stringify(text).replace(/\\n/g, '').replace(/[.,;\s]/g, '');

async function quizFolders(directory: string, skipped: Set<string>): Promise<string[]> {
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory()
    && !entry.name.includes('BACKUP') && !skipped.has(path.relative(content, path.join(directory, entry.name))));
  if (entries.some(entry => entry.name === 'questions')) return [directory];
  return (await Promise.all(entries.map(entry => quizFolders(path.join(directory, entry.name), skipped)))).flat();
}

const { values: options, positionals } = parseArgs({ allowPositionals: true, options: {
  write: { type: 'boolean' }, skip: { type: 'string', multiple: true }, report: { type: 'string' },
} });
const folders = (await Promise.all((positionals.length ? positionals : [content])
  .map(folder => quizFolders(path.resolve(folder), new Set(options.skip))))).flat().sort();
const backup = path.join(homedir(), 'Library/Application Support/GetGo Tools/backups', `v3-own-line-maths-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const report = {
  mode: options.write ? 'write' : 'check', quizzes: folders.length, questions: 0, backup: undefined as string | undefined,
  fixed: [] as Array<{ file: string; status: string; dynamic: boolean; before: unknown; after: unknown }>, left: [] as string[], errors: [] as string[],
};
for (const directory of folders) {
  let changed = false;
  for (const name of (await fs.readdir(path.join(directory, 'questions'))).filter(item => /^q\d+[^.]*\.json$/.test(item))) {
    const file = path.join(directory, 'questions', name);
    const label = path.relative(content, file);
    try {
      const bytes = await fs.readFile(file, 'utf8');
      const question = JSON.parse(bytes) as CompetitionQuestionV2;
      if (question.type !== 'competition-question') continue;
      report.questions += 1;
      const next = structuredClone(question);
      if (question.text.en) next.text.en = ownLineText(question.text.en, 'en');
      if (question.text.vi) next.text.vi = ownLineText(question.text.vi, 'vi');
      if (question.dynamic) {
        const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8').catch(() => '{}')) as { sharedCode?: string };
        const record = { question_no: question.order + 1, advancedDynamic: question.dynamic };
        const result = await ownLineDynamic(record, manifest.sharedCode ?? '');
        if (result.left) { report.left.push(label); continue; }
        if (result.dynamic) {
          const { compiledJs } = await questionService.buildDynamic({ ...record, advancedDynamic: result.dynamic });
          next.dynamic = { ...question.dynamic, ...result.dynamic, compiledJs };
        }
      }
      if (equal(next, question)) continue;
      if (!equal(tight({ ...next, dynamic: null, text: bare(next.text) }), tight({ ...question, dynamic: null, text: bare(question.text) }))) throw new Error('More than spacing and endings changed.');
      if (options.write) {
        const copy = path.join(backup, label);
        await fs.mkdir(path.dirname(copy), { recursive: true });
        await fs.writeFile(copy, bytes, { flag: 'wx' });
        report.backup = backup;
        await fs.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2) + (bytes.endsWith('\n') ? '\n' : ''));
        if (await fs.readFile(file, 'utf8') !== bytes) {
          await fs.rm(`${file}.tmp`);
          throw new Error('The question was edited during the check; run again.');
        }
        await fs.rename(`${file}.tmp`, file);
        changed = true;
      }
      report.fixed.push({ file: label, status: question.status, dynamic: next.dynamic !== question.dynamic && !equal(next.dynamic, question.dynamic), before: question.text, after: next.text });
    } catch (error) { report.errors.push(`${label} ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (changed) await invalidateQuizPublished(path.join(directory, 'manifest.json'));
}
if (options.report) await fs.writeFile(options.report, JSON.stringify(report, null, 2));
log(JSON.stringify({ ...report, fixed: report.fixed.length }, null, 2));
if (report.errors.length) process.exitCode = 1;
