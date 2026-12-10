import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CodexCliAiProvider } from '../src/features/ai/main/codex-cli-ai.js';
import { questionService } from '../src/features/quiz-editor/components/question-service.js';
import { withContentDataset } from '../src/features/topics/repository/content-source.js';
import { discoverContentV3Folders } from '../src/features/topics/repository/content-v3-folder-discovery.js';
import { loadContentV2Quiz, loadContentV2Topic, saveContentV2Question } from '../src/features/topics/repository/content-v2-repository.js';

type ChoiceAnswer = { correct: string; choices: Record<string, unknown> };
type Repair = { staticEn: string; staticVi: string; dynamicSource: string; reason: string };

const bullet = /^\s*[-*+]\s+(?:([A-Z])\s*:\s*)?(.+?)\s*=\s*([^=]+?)\s*$/u;

export function canonicalExpression(value: unknown): string {
  return String(value ?? '')
    .replace(/#math:\{.*?"latex":"([^"]+)".*?\}#/gu, '$1')
    .replace(/\\times|×/gu, '*')
    .replace(/([\d)])\s*[xX]\s*(?=[\d(])/gu, '$1*')
    .replace(/\\div|÷/gu, '/')
    .replace(/[(){}\[\]\s]/gu, '')
    .replace(/−/gu, '-')
    .toLowerCase();
}

export function explanationRows(value: unknown) {
  return String(value ?? '').split(/\r?\n/u).flatMap(line => {
    const match = bullet.exec(line);
    return match ? [{ label: match[1] ?? '', expression: match[2]!.trim(), result: match[3]!.trim() }] : [];
  });
}

function conclusion(value: string): string {
  const lines = value.split(/\r?\n/u);
  const lastBullet = lines.reduce((last, line, index) => bullet.test(line) ? index : last, -1);
  return lines.slice(lastBullet + 1).join(' ').trim();
}

export function validateChoiceExplanation(value: unknown, answer: ChoiceAnswer, locale: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${locale}: missing explanation`);
  const entries = Object.entries(answer.choices);
  const rows = explanationRows(value);
  if (rows.length !== entries.length)
    throw new Error(`${locale}: expected ${entries.length} labelled calculations, received ${rows.length}`);
  for (const [label, expression] of entries) {
    const matching = rows.filter(row => row.label === label);
    if (matching.length !== 1) throw new Error(`${locale}: choice ${label} must appear exactly once`);
    if (canonicalExpression(matching[0]!.expression) !== canonicalExpression(expression))
      throw new Error(`${locale}: choice ${label} calculation does not match ${String(expression)}`);
  }
  if (!new RegExp(`\\b${answer.correct}\\b`, 'u').test(conclusion(value)))
    throw new Error(`${locale}: conclusion must identify ${answer.correct} as correct`);
}

export function needsChoiceExplanationRepair(question: any): boolean {
  const answer = question.answer as ChoiceAnswer | undefined;
  if (!answer?.correct || !answer.choices || Object.keys(answer.choices).length < 2) return false;
  const expectedExpressions = Object.values(answer.choices).map(canonicalExpression).sort();
  const choiceEvaluationLocales = ['en', 'vi'].filter(locale => {
    const rows = explanationRows(question.explanation?.[locale]);
    return rows.length === expectedExpressions.length
      && rows.map(row => canonicalExpression(row.expression)).sort().every((value, index) => value === expectedExpressions[index]);
  });
  const staticNeedsRepair = choiceEvaluationLocales.some(locale => {
    try { validateChoiceExplanation(question.explanation?.[locale], answer, locale); return false; }
    catch { return true; }
  });
  const source = String(question.dynamic?.explanationGeneratorTs ?? '');
  const dynamicNeedsRepair = choiceEvaluationLocales.length > 0 && /-\s*\$\{[^}]+\}/u.test(source)
    && !/Object\.entries\(answer\.choices\)|answer\.correct/u.test(source);
  return staticNeedsRepair || dynamicNeedsRepair;
}

function args() {
  const values = process.argv.slice(2);
  const files = values.flatMap((value, index) => value === '--file' && values[index + 1] ? [values[index + 1]!] : []);
  const limitAt = values.indexOf('--limit');
  return { write: values.includes('--write'), files, limit: limitAt >= 0 ? Number(values[limitAt + 1]) : Infinity };
}

const schema = { type: 'object', additionalProperties: false,
  required: ['staticEn', 'staticVi', 'dynamicSource', 'reason'], properties: {
    staticEn: { type: 'string' }, staticVi: { type: 'string' }, dynamicSource: { type: 'string' }, reason: { type: 'string' },
  } } as const;

async function candidateFiles(root: string, selected: string[]) {
  if (selected.length) return selected.map(file => path.resolve(file));
  const index = await discoverContentV3Folders(path.join(root, 'content-v3'));
  const files: string[] = [];
  for (const quiz of index.quizzes.values()) {
    const directory = path.join(quiz.directory, 'questions');
    for (const name of await fs.readdir(directory).catch(() => []))
      if (/^q\d+\.json$/u.test(name)) files.push(path.join(directory, name));
  }
  return files;
}

async function validateDynamic(question: any, quiz: any, source: string) {
  const candidate = { ...question, question_no: Number(question.id.replace(/^q/u, '')),
    advancedDynamic: { ...question.dynamic, explanationGeneratorTs: source } };
  const build = await questionService.buildDynamic(candidate);
  for (let sample = 0; sample < 31; sample += 1) {
    const generated: any = await questionService.generateDynamic(candidate, sample === 0, quiz.sharedCode ?? '');
    const answer = generated.question.answer as ChoiceAnswer;
    validateChoiceExplanation(generated.question.explanation?.en, answer, `dynamic en sample ${sample}`);
    validateChoiceExplanation(generated.question.explanation?.vi, answer, `dynamic vi sample ${sample}`);
  }
  return build.compiledJs;
}

async function main() {
  const options = args();
  const workspace = process.cwd();
  const repository = path.resolve(workspace, '../tnp-getgo-quizzes');
  const files = await candidateFiles(repository, options.files);
  const candidates: Array<{ filePath: string; question: any }> = [];
  for (const filePath of files) {
    const question = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (needsChoiceExplanationRepair(question)) candidates.push({ filePath, question });
    if (candidates.length >= options.limit) break;
  }
  if (!options.write) {
    console.log(JSON.stringify({ mode: 'check', scanned: files.length, candidates: candidates.map(item => path.relative(repository, item.filePath)) }, null, 2));
    if (candidates.length) process.exitCode = 1;
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/gu, '-');
  const backupRoot = path.join(repository, '.repair-backups', `v3-choice-explanations-${timestamp}`);
  const inventory = candidates.map(({ filePath }) => path.relative(repository, filePath));
  await fs.mkdir(backupRoot, { recursive: true });
  await fs.writeFile(path.join(backupRoot, 'inventory.json'), `${JSON.stringify(inventory, null, 2)}\n`);
  for (const { filePath } of candidates) {
    const relative = path.relative(repository, filePath);
    const backup = path.join(backupRoot, relative);
    await fs.mkdir(path.dirname(backup), { recursive: true });
    const bytes = await fs.readFile(filePath);
    await fs.writeFile(backup, bytes);
    if (createHash('sha256').update(await fs.readFile(backup)).digest('hex') !== createHash('sha256').update(bytes).digest('hex'))
      throw new Error(`Backup verification failed: ${relative}`);
  }

  const index = await discoverContentV3Folders(path.join(repository, 'content-v3'));
  const provider = new CodexCliAiProvider(workspace);
  const results = [];
  for (const { filePath, question } of candidates) {
    const quiz = [...index.quizzes.values()].find(item => filePath.startsWith(`${item.directory}${path.sep}`));
    if (!quiz) throw new Error(`Quiz not found for ${filePath}`);
    const response = await provider.generate({
      promptCacheKey: 'getgo-choice-explanation-repair-v1', outputSchema: schema,
      systemPrompt: `Rewrite only the bilingual static and dynamic explanations. Evaluate every displayed choice and prefix each calculation with its ACTUAL displayed letter. Map letters from answer.choices, never array position. The conclusion must use answer.correct and say why that letter is correct. Dynamic choices may shuffle: derive each label by matching the generated expression to Object.entries(answer.choices), and derive the conclusion letter from answer.correct. Preserve parameters, question logic, answers and assets. Use QB.fmt and QB.maths.calc. Return complete English, Vietnamese and explanationGeneratorTs replacements. Do not edit files.`,
      payload: { question: { text: question.text, answer: question.answer, explanation: question.explanation, dynamic: question.dynamic } },
    } as any);
    const repair = response.output as Repair;
    validateChoiceExplanation(repair.staticEn, question.answer, 'static en');
    validateChoiceExplanation(repair.staticVi, question.answer, 'static vi');
    const compiledJs = await validateDynamic(question, quiz.fields, repair.dynamicSource);
    const next = structuredClone(question);
    next.explanation = { ...question.explanation, en: repair.staticEn, vi: repair.staticVi };
    next.dynamic = { ...question.dynamic, explanationGeneratorTs: repair.dynamicSource, compiledJs };
    next.status = 'pending';
    next.reviewStages = { ...(question.reviewStages ?? {}), static: false, dynamic: false };
    const now = new Date().toISOString();
    next.aiFixHistory = [...(question.aiFixHistory ?? []), { changes: [{ field: 'explanationGeneratorTs', source: repair.dynamicSource, reason: repair.reason }],
      staticQuestionChanges: [{ path: '/explanation/en', operation: 'set', value: repair.staticEn, reason: repair.reason },
        { path: '/explanation/vi', operation: 'set', value: repair.staticVi, reason: repair.reason }],
      explanation: repair.reason, warnings: [], summary: { parameterizedValues: [], explanation: repair.reason, assumptions: [], warnings: [], confidence: 1 },
      proposal: { ...next.dynamic, parameterizedValues: [], explanation: repair.reason, assumptions: [], warnings: [], confidence: 1 },
      generatedAt: now, model: response.model, usage: response.usage, request: { scope: 'Choice-expression explanation repair' } }];
    await withContentDataset(repository, 'v3', async () => {
      const topic = await loadContentV2Topic(repository, quiz.fields.topicId);
      const loadedQuiz = await loadContentV2Quiz(repository, topic.id, quiz.id);
      await saveContentV2Question(repository, topic, loadedQuiz, next);
    });
    results.push({ file: path.relative(repository, filePath), reason: repair.reason });
    console.log(JSON.stringify(results.at(-1)));
  }
  console.log(JSON.stringify({ mode: 'write', repaired: results.length, backup: backupRoot }, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
