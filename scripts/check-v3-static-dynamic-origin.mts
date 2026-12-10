import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { questionService, formatAuthoringChoice } from '../src/features/quiz-editor/components/question-service.js';
import type { QuestionContentDifference } from '../src/features/quiz-editor/domain/question-comparison.js';
import { originStaticDifferences } from '../src/features/quiz-editor/domain/static-dynamic-origin.js';
import type { ContentV2Question } from '../src/features/topics/domain/content-v2.js';
import { withContentDataset } from '../src/features/topics/repository/content-source.js';
import { discoverContentV3Folders } from '../src/features/topics/repository/content-v3-folder-discovery.js';
import {
  loadContentV2Quiz,
  loadContentV2Topic,
  saveContentV2Question,
} from '../src/features/topics/repository/content-v2-repository.js';

type CompetitionQuestion = Extract<ContentV2Question, { type: 'competition-question' }>;
type Mismatch = { file: string; topicId: string; quizId: string; questionId: string; differences: QuestionContentDifference[] };

function toOriginRecord(question: CompetitionQuestion) {
  return {
    question_no: Number(question.id.replace(/^q/u, '')) || question.order + 1,
    category: question.category,
    text_en: question.text.en,
    text_vn: question.text.vi,
    image_datas: question.assets,
    answer: question.answer,
    explanation: question.explanation,
    reviewStages: question.reviewStages,
    staticReviewHistory: question.staticReviewHistory,
    aiResponse: question.aiResponse,
    aiFixHistory: question.aiFixHistory,
    authoringMode: 'advanced-dynamic',
    advancedDynamic: question.dynamic,
  };
}

function safeJson(value: unknown): string {
  return JSON.stringify(value, (_key, child) => typeof child === 'string'
    ? child.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/gu, '\uFFFD')
    : child, 2);
}

export function replaceStaticFromOrigin(stored: CompetitionQuestion, dynamic: any): CompetitionQuestion {
  if (dynamic?.answer === undefined) throw new Error('Origin output is missing answer.');
  const next = structuredClone(stored);
  if (typeof dynamic.category === 'string' && dynamic.category) next.category = dynamic.category;
  else delete next.category;
  next.text = {
    en: structuredClone(dynamic.text_en ?? ''),
    ...(dynamic.text_vn === undefined ? {} : { vi: structuredClone(dynamic.text_vn) }),
  };
  next.assets = Array.isArray(dynamic.image_datas)
    ? dynamic.image_datas.filter((value: unknown): value is string => typeof value === 'string' && value.startsWith('asset:'))
    : [];
  next.answer = structuredClone(dynamic.answer);
  const explanation = dynamic.explanation;
  if (typeof explanation === 'string') next.explanation = { en: explanation, images: [] };
  else if (explanation && typeof explanation === 'object' && !Array.isArray(explanation)) {
    const record = explanation as Record<string, unknown>;
    next.explanation = {
      ...(typeof record.en === 'string' ? { en: record.en } : {}),
      ...(typeof record.vi === 'string' ? { vi: record.vi } : {}),
      images: Array.isArray(record.images)
        ? record.images.filter((value): value is string => typeof value === 'string' && value.startsWith('asset:'))
        : [],
    };
  } else delete next.explanation;
  next.status = 'pending';
  next.reviewStages = { static: false, dynamic: next.reviewStages?.dynamic ?? false };
  return next;
}

function options() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: npm run check:v3-static-dynamic-origin -- [--file PATH] [--output PATH] [--write]');
    console.log('Default mode reports rendered origin/static differences. --write replaces static fields and records static review history.');
    process.exit(0);
  }
  const outputAt = args.indexOf('--output');
  const files = args.flatMap((value, index) => value === '--file' && args[index + 1] ? [path.resolve(args[index + 1]!)] : []);
  return {
    write: args.includes('--write'),
    files,
    output: outputAt >= 0 && args[outputAt + 1] ? path.resolve(args[outputAt + 1]!) : undefined,
  };
}

async function questionFiles(repository: string, selected: string[]) {
  if (selected.length) return selected;
  const index = await discoverContentV3Folders(path.join(repository, 'content-v3'));
  const files: string[] = [];
  for (const quiz of index.quizzes.values()) {
    const directory = path.join(quiz.directory, 'questions');
    for (const name of await fs.readdir(directory).catch(() => []))
      if (/^q\d+\.json$/u.test(name)) files.push(path.join(directory, name));
  }
  return files.sort();
}

async function main() {
  const flags = options();
  const repository = path.resolve(process.cwd(), '../tnp-getgo-quizzes');
  const index = await discoverContentV3Folders(path.join(repository, 'content-v3'));
  const files = await questionFiles(repository, flags.files);
  const mismatches: Mismatch[] = [];
  const errors: Array<{ file: string; error: string }> = [];
  const generated = new Map<string, { stored: CompetitionQuestion; dynamic: any; quiz: any }>();

  for (const filePath of files) {
    const relative = path.relative(repository, filePath);
    try {
      const stored = JSON.parse(await fs.readFile(filePath, 'utf8')) as ContentV2Question;
      if (stored.type !== 'competition-question' || !stored.dynamic) continue;
      const quiz = [...index.quizzes.values()].find(item => filePath.startsWith(`${item.directory}${path.sep}`));
      if (!quiz) throw new Error('Owning quiz was not found.');
      const record = toOriginRecord(stored);
      const origin = await questionService.generateDynamic(record, true, quiz.fields.sharedCode ?? '');
      const differences = originStaticDifferences(origin.question, record, formatAuthoringChoice);
      if (!differences.length) continue;
      mismatches.push({ file: relative, topicId: quiz.fields.topicId, quizId: quiz.id, questionId: stored.id, differences });
      generated.set(filePath, { stored, dynamic: origin.question, quiz });
    } catch (cause) {
      errors.push({ file: relative, error: cause instanceof Error ? cause.message : String(cause) });
    }
  }

  let backupRoot: string | undefined;
  const fixed: string[] = [];
  if (flags.write && mismatches.length) {
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
    backupRoot = path.join(repository, '.repair-backups', `v3-static-dynamic-origin-${stamp}`);
    await fs.mkdir(backupRoot, { recursive: true });
    await fs.writeFile(path.join(backupRoot, 'inventory.json'), `${safeJson(mismatches)}\n`);
    for (const mismatch of mismatches) {
      const filePath = path.join(repository, mismatch.file);
      const item = generated.get(filePath);
      if (!item) throw new Error(`Missing generated origin: ${mismatch.file}`);
      const bytes = await fs.readFile(filePath);
      const backup = path.join(backupRoot, mismatch.file);
      await fs.mkdir(path.dirname(backup), { recursive: true });
      await fs.writeFile(backup, bytes);
      if (createHash('sha256').update(await fs.readFile(backup)).digest('hex') !== createHash('sha256').update(bytes).digest('hex'))
        throw new Error(`Backup verification failed: ${mismatch.file}`);
      const next = replaceStaticFromOrigin(item.stored, item.dynamic);
      await withContentDataset(repository, 'v3', async () => {
        const topic = await loadContentV2Topic(repository, mismatch.topicId);
        const quiz = await loadContentV2Quiz(repository, topic.id, mismatch.quizId);
        await saveContentV2Question(repository, topic, quiz, next);
      });
      const saved = JSON.parse(await fs.readFile(filePath, 'utf8')) as CompetitionQuestion;
      const savedRecord = toOriginRecord(saved);
      if (originStaticDifferences(item.dynamic, savedRecord, formatAuthoringChoice).length) throw new Error(`Fix verification failed: ${mismatch.file}`);
      const history = saved.staticReviewHistory?.at(-1);
      if (!history || history.reviewedAt || saved.reviewStages?.static !== false)
        throw new Error(`Static review history verification failed: ${mismatch.file}`);
      fixed.push(mismatch.file);
    }
  }

  const report = {
    mode: flags.write ? 'write' : 'check', scanned: files.length, mismatches, errors, fixed,
    ...(backupRoot ? { backup: path.relative(repository, backupRoot) } : {}),
  };
  const output = `${safeJson(report)}\n`;
  if (flags.output) {
    await fs.mkdir(path.dirname(flags.output), { recursive: true });
    await fs.writeFile(flags.output, output);
    console.log(JSON.stringify({ mode: report.mode, scanned: report.scanned, mismatches: mismatches.length, errors: errors.length, fixed: fixed.length, output: flags.output, ...(report.backup ? { backup: report.backup } : {}) }, null, 2));
  } else console.log(output.trimEnd());
  if (errors.length || (!flags.write && mismatches.length)) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
