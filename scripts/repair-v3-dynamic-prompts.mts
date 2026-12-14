import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import { questionService, type RuntimeQuestion } from '../src/features/quiz-editor/components/question-service.js';
import { questionHasDynamicParams } from '../src/features/quiz-editor/domain/question-dynamics.js';
import type { CompetitionQuestionV2 } from '../src/features/topics/domain/content-v2.js';
import { discoverContentV3Folders, type ContentV3FolderNode } from '../src/features/topics/repository/content-v3-folder-discovery.js';
import { imageAssetPath } from '../src/shared/domain/image-asset-reference.js';
import { inlineImageAssetReferences } from '../src/shared/domain/inline-image-asset.js';
import { applyEdits, optionEdits, questionObject, withoutVietnameseOptions, type Edit } from './v3-dynamic-prompt-edits.mjs';

type Dynamic = NonNullable<CompetitionQuestionV2['dynamic']>;
type Plan = { file: string; original: Buffer; next: CompetitionQuestionV2; fixes: string[] };
type TextField = 'text_en' | 'text_vn';
type InlinePatch = { marker?: string; markdown: string };
type Inline = Partial<Record<TextField, InlinePatch>>;
const inlineMarkdown = /!\[[^\]\r\n]*\]\(asset:[^\s)]+\)/gu;
const figureCue = /\b(?:as shown|use the figure|see (?:the )?(?:diagram|figure)|shown (?:below|above)|the (?:table|diagram|figure) (?:below|above))\b|(?:như hình|xem hình|hình bên|dựa vào hình)/iu;
const asText = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.join('\n') : '';
const compactText = (value: unknown) => asText(value).replace(/\s+/gu, ' ').trim();
const refs = (value: unknown) => inlineImageAssetReferences(asText(value));
const assetKey = (value: unknown) => typeof value === 'string' && value.startsWith('asset:') ? imageAssetPath(value) : value;
const hasAsset = (references: unknown[], asset: string) => references.some(ref => assetKey(ref) === assetKey(asset));
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function render(question: CompetitionQuestionV2, dynamic: Dynamic, quiz: ContentV3FolderNode, seed?: number) {
  const previous = Math.random;
  const log = console.log;
  const debug = console.debug;
  const info = console.info;
  console.log = console.debug = console.info = () => {};
  let state = seed ?? 0;
  if (seed !== undefined) Math.random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return questionService.generateDynamic(
    { question_no: question.order + 1, advancedDynamic: dynamic }, seed === undefined, String(quiz.fields.sharedCode ?? ''),
  ).then(result => result.question).finally(() => {
    Math.random = previous;
    console.log = log;
    console.debug = debug;
    console.info = info;
  });
}

function inlineAdditions(question: CompetitionQuestionV2, origin: RuntimeQuestion, viStem?: string): Inline {
  const additions: Inline = {};
  const fields: Array<[TextField, unknown, unknown]> = [
    ['text_en', question.text.en, origin.text_en], ['text_vn', question.text.vi, viStem ?? origin.text_vn],
  ];
  for (const [field, stored, generated] of fields) {
    const expected = refs(stored);
    const actual = refs(generated);
    if (expected.every(asset => hasAsset(actual, asset))) continue;
    // Only copy a trailing block when the preceding stem already matches.
    const staticText = asText(stored).trimEnd();
    const trailing = /(?:\n[ \t]*!\[[^\]\r\n]*\]\(asset:[^\s)]+\)[ \t]*)+$/u.exec(staticText);
    if (trailing && typeof generated === 'string'
      && equal(expected.map(assetKey), [...actual, ...refs(trailing[0])].map(assetKey))
      && generated.trim() === staticText.slice(0, trailing.index).trim()) {
      additions[field] = { markdown: trailing[0] };
      continue;
    }
    // A unique placeholder can identify a mid-sentence figure without guessing its position.
    const marker = '→';
    const images = staticText.match(inlineMarkdown) ?? [];
    if (typeof generated === 'string' && generated.split(marker).length === 2
      && images.length === 1 && generated.trim() === staticText.replace(images[0]!, marker).trim()) {
      additions[field] = { marker, markdown: images[0]! };
      continue;
    }
    throw new Error(`${field} has missing inline figures with ambiguous placement.`);
  }
  return additions;
}

async function assetEdits(
  quiz: ContentV3FolderNode, question: CompetitionQuestionV2, origin: RuntimeQuestion,
  object: NonNullable<ReturnType<typeof questionObject>>, viStem?: string,
) {
  const inline = inlineAdditions(question, origin, viStem);
  const separate = origin.image_datas ?? [];
  const present = [...separate, ...refs(origin.text_en), ...refs(viStem ?? origin.text_vn)];
  const missing = question.assets.filter(asset => !hasAsset(present, asset));
  const additions = [...missing, ...Object.values(inline).flatMap(item => refs(item.markdown))];
  for (const asset of new Set(additions)) {
    const name = imageAssetPath(asset);
    if (!name || path.basename(name) !== name || !(await fs.stat(path.join(quiz.directory, 'assets', name))).isFile())
      throw new Error(`Static asset is unavailable: ${asset}`);
  }
  const edits: Edit[] = [];
  let assets: string[] | undefined;
  if (missing.length) {
    const stem = asText(origin.text_en);
    if (figureCue.test(stem) || figureCue.test(asText(origin.text_vn))
      || compactText(stem) !== compactText(question.text.en))
      throw new Error('Missing standalone figure may carry problem data. Review the figure against randomized prompts.');
    // Keep existing image references (including their metadata) for figures already displayed.
    assets = question.assets.map(asset => separate.find(ref => assetKey(ref) === assetKey(asset)) ?? asset);
    if (!equal(assets.filter(ref => hasAsset(separate, ref)), separate)
      || assets.some(ref => hasAsset(present, ref) && !hasAsset(separate, ref)))
      throw new Error('Static and Dynamic question images overlap in different orders or placements.');
    const current = object.property('image_datas');
    if (current) {
      if (!ts.isPropertyAssignment(current) || !ts.isArrayLiteralExpression(current.initializer)
        || !current.initializer.elements.every(ts.isStringLiteralLike))
        throw new Error('Dynamic image_datas is computed, so its variant-specific images need manual review.');
      edits.push({ start: object.start(current.initializer), end: object.end(current.initializer), text: JSON.stringify(assets) });
    } else {
      if (object.result.properties.some(ts.isSpreadAssignment))
        throw new Error('Dynamic images may come from a spread property.');
      const first = object.result.properties[0]!;
      edits.push({ start: object.start(first), end: object.start(first), text: `image_datas: ${JSON.stringify(assets)},\n    ` });
    }
  }
  return { inline, assets, edits };
}

function validateSample(before: RuntimeQuestion, after: RuntimeQuestion, options: boolean, inline: Inline, assets?: string[]) {
  const expected = { ...before };
  if (options) {
    const stem = withoutVietnameseOptions(before.text_vn, before.text_en, before.answer.choices);
    if (stem) expected.text_vn = stem;
  }
  for (const field of ['text_en', 'text_vn'] as const) {
    const patch = inline[field];
    if (patch) {
      const text = asText(expected[field]);
      if (patch.marker && text.split(patch.marker).length !== 2)
        throw new Error(`Inline figure marker is ambiguous in ${field}.`);
      expected[field] = patch.marker ? text.replace(patch.marker, () => patch.markdown) : text + patch.markdown;
    }
  }
  if (assets) expected.image_datas = assets;
  if (!equal(expected, after)) throw new Error('Rendered sample changed outside the intended prompt and image edits.');
}

async function planQuestion(question: CompetitionQuestionV2, quiz: ContentV3FolderNode) {
  const dynamic = question.dynamic!;
  const origin = await render(question, dynamic, quiz);
  const stem = withoutVietnameseOptions(origin.text_vn, origin.text_en, origin.answer.choices);
  const missingInline = (['en', 'vi'] as const).some(locale =>
    refs(question.text[locale]).some(ref => !hasAsset(refs(locale === 'en' ? origin.text_en : stem ?? origin.text_vn), ref)));
  const present = [...(origin.image_datas ?? []), ...refs(origin.text_en), ...refs(stem ?? origin.text_vn)];
  const missingSeparate = question.assets.some(ref => !hasAsset(present, ref));
  if (!stem && !missingInline && !missingSeparate) return undefined;

  let source = dynamic.questionGeneratorTs;
  let object = questionObject(source);
  if (!object) throw new Error('Prompt defects need a manual edit in this generator structure.');
  const fixes = [];
  if (stem) {
    let trimmed: string | undefined;
    for (const edit of optionEdits(source, object, stem)) {
      const attempt = applyEdits(source, [edit]);
      try {
        const sample = await render(question, { ...dynamic, questionGeneratorTs: attempt }, quiz);
        validateSample(origin, sample, true, {});
        trimmed = attempt;
        break;
      } catch {
        // Another template boundary may be the exact start of the rendered options.
      }
    }
    if (!trimmed) throw new Error('Translated options found, but the prompt template cannot be trimmed safely.');
    source = trimmed;
    object = questionObject(source)!;
    fixes.push('Vietnamese answer options');
  }

  const { inline, assets, edits } = await assetEdits(quiz, question, origin, object, stem);
  for (const field of ['text_en', 'text_vn'] as const) {
    const patch = inline[field];
    if (!patch) continue;
    const prop = object.property(field);
    if (!prop || !ts.isPropertyAssignment(prop)) throw new Error(`Cannot append the inline figure to ${field} safely.`);
    const start = object.start(prop.initializer);
    const end = object.end(prop.initializer);
    const authored = source.slice(start, end);
    if (patch.marker) {
      if (authored.split(patch.marker).length !== 2 || !ts.isTaggedTemplateExpression(prop.initializer)
        || /[\\`$]/u.test(patch.markdown))
        throw new Error(`Cannot locate a unique authored inline marker in ${field}.`);
      edits.push({ start, end, text: authored.replace(patch.marker, () => patch.markdown) });
    } else edits.push({ start, end, text: `(${authored}) + ${JSON.stringify(patch.markdown)}` });
  }
  if (missingInline || missingSeparate) fixes.push('missing prompt images');
  const next = { ...dynamic, questionGeneratorTs: applyEdits(source, edits) };
  validateSample(origin, await render(question, next, quiz), Boolean(stem), inline, assets);
  for (let seed = 1; seed <= 30; seed++) {
    const sample = seed * 0x9e3779b1;
    const before = await render(question, dynamic, quiz, sample);
    const after = await render(question, next, quiz, sample);
    validateSample(before, after, Boolean(stem), inline, assets);
  }
  const built = await questionService.buildDynamic({ question_no: question.order + 1, advancedDynamic: next });
  return { fixes, dynamic: { ...next, compiledJs: built.compiledJs } };
}

const repository = fileURLToPath(new URL('../../tnp-getgo-quizzes/', import.meta.url));
const git = (args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trimEnd();
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function applyPlans(plans: Plan[]) {
  const parent = path.join(repository, '.repair-backups');
  await fs.mkdir(parent, { recursive: true });
  const backup = await fs.mkdtemp(path.join(parent, 'v3-dynamic-prompts-'));
  const inventory = [];
  for (const plan of plans) {
    const original = path.join(backup, plan.file);
    await fs.mkdir(path.dirname(original), { recursive: true });
    await fs.writeFile(original, plan.original, { flag: 'wx' });
    if (!(await fs.readFile(original)).equals(plan.original)) throw new Error(`Backup verification failed: ${plan.file}`);
    inventory.push({ file: plan.file, sha256: hash(plan.original), fixes: plan.fixes,
      gitStatus: git(['status', '--porcelain', '--ignored', '--untracked-files=all', '--', plan.file]) || 'tracked and clean' });
  }
  await fs.writeFile(path.join(backup, 'inventory.json'), JSON.stringify({ head: git(['rev-parse', 'HEAD']), backup, files: inventory }, null, 2) + '\n');
  console.log(JSON.stringify({ backup }));
  const unchanged = async (plan: Plan) => {
    if (!(await fs.readFile(path.join(repository, plan.file))).equals(plan.original))
      throw new Error(`Question changed after scanning: ${plan.file}`);
  };
  for (const plan of plans) await unchanged(plan);
  for (const plan of plans) {
    const file = path.join(repository, plan.file);
    const temporary = await fs.mkdtemp(path.join(path.dirname(file), '.repair-dynamic-'));
    try {
      const replacement = path.join(temporary, 'question.json');
      await fs.writeFile(replacement, JSON.stringify(plan.next, null, 2) + '\n');
      await unchanged(plan);
      await fs.rename(replacement, file);
    } finally {
      await fs.rm(temporary, { recursive: true, force: true });
    }
  }
}

const { values } = parseArgs({ options: { quiz: { type: 'string' }, question: { type: 'string' },
  write: { type: 'boolean' }, verbose: { type: 'boolean' }, help: { type: 'boolean' } } });
if (values.help) {
  console.log('npm run repair:v3-dynamic-prompts -- [--quiz ID [--question qN]] [--verbose] [--write]');
  process.exit(0);
}
if (values.question && !values.quiz) throw new Error('--question requires --quiz.');
const index = await discoverContentV3Folders(path.join(repository, 'content-v3'));
const quizzes = [...index.quizzes.values()].filter(quiz => !values.quiz || quiz.id === values.quiz);
if (!quizzes.length) throw new Error(`Quiz not found: ${values.quiz}`);
const problems: Array<{ file: string; reason: string }> = [];
const plans: Plan[] = [];
let scanned = 0;
let matched = 0;
for (const quiz of quizzes) {
  const directory = path.join(quiz.directory, 'questions');
  const names = await fs.readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  for (const name of names.sort()) {
    if (!name.endsWith('.json') || (values.question && name !== `${values.question}.json`)) continue;
    matched++;
    const file = path.relative(repository, path.join(directory, name));
    try {
      const original = await fs.readFile(path.join(repository, file));
      const question = JSON.parse(original.toString('utf8')) as CompetitionQuestionV2;
      if (question.type !== 'competition-question' || !question.dynamic || !questionHasDynamicParams(question.dynamic)) continue;
      scanned++;
      const plan = await planQuestion(question, quiz);
      if (!plan) continue;
      plans.push({ file, original, fixes: plan.fixes, next: { ...question, dynamic: plan.dynamic,
        reviewStages: { static: question.reviewStages?.static ?? question.status === 'reviewed', dynamic: false } } });
    } catch (error) {
      problems.push({ file, reason: errorText(error) });
    }
  }
}
if (values.question && !matched) throw new Error(`Question not found: ${values.question}`);
if (values.write && plans.length) await applyPlans(plans);
console.log(JSON.stringify({ mode: values.write ? 'write' : 'check', scanned,
  [values.write ? 'repaired' : 'repairable']: plans.length, unresolved: problems.length,
  ...(values.verbose ? { questions: plans.map(({ file, fixes }) => ({ file, fixes })), problems } : {}) }, null, 2));
if (problems.length) process.exitCode = 1;
