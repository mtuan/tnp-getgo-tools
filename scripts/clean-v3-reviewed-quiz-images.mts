/**
 * Removes unused images from fully reviewed V3 quizzes.
 *
 * A quiz is fully reviewed when every question (context questions aside) is reviewed on both Static and Dynamic, by
 * the Quizzes page's rule (`reviewStages`, falling back to `status`). For such a quiz, an image in its own `assets/`
 * folder is kept when the published quiz uses it: the same references Dev/Prod deploy uploads (text, assets, answers,
 * explanations, shared contexts, compiled dynamic code), plus images dynamic code names by a template such as
 * `asset:page-004-image-${id}.png`, plus images named in quiz.json / manifest.json. Every other image file goes.
 *
 * Only the quiz's own `assets/` folder is touched, never sub-folders (icons/) or a topic's shared assets, which other
 * quizzes may use. Authoring data (source extraction, review history, AI transcripts) does not keep an image.
 *
 * Dry run by default. --apply moves the files into a backup folder (same relative paths) instead of deleting them.
 *
 *   npx tsx scripts/clean-v3-reviewed-quiz-images.mts [--apply] [--topic PATH_PREFIX] [--root PATH] [--report FILE]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildQuizContent, scanContentV3Tree, type BuiltQuizSummary } from '../src/features/content-v3-deploy/main/v3-local-catalog.js';

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
};
const apply = args.includes('--apply');
const topicPrefix = option('--topic');
const root = path.resolve(option('--root') ?? '../tnp-getgo-quizzes/content-v3');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.resolve(option('--report') ?? `tmp/v3-image-cleanup-${stamp}.md`);
const backupRoot = path.resolve('../backups', `v3-image-cleanup-${stamp}`);
const imageFile = /\.(avif|gif|jpe?g|png|svg|webp)$/i;
const authoringOnlyKeys = new Set(['sourceContent', 'staticReviewHistory', 'aiResponse', 'aiFixHistory', 'feedback', 'aiInstruction']);

type JsonRecord = Record<string, unknown>;
type QuizResult = { relative: string; questions: number; reviewed: number; kept: string[]; remove: string[]; removeBytes: number; authoringOnly: string[] };

const readJson = (file: string) => fs.readFile(file, 'utf8').then((text) => JSON.parse(text) as JsonRecord, () => null);
const literal = /asset:([A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9]+)/g;
const template = /asset:((?:[A-Za-z0-9._-]|\$\{[^}]*\})+)/g;

/** Names a text refers to: literal `asset:x.png`, and every file a template `asset:x-${n}.png` can match. */
function namesIn(text: string, files: string[], into: Set<string>) {
  for (const match of text.matchAll(literal)) into.add(match[1]);
  for (const match of text.matchAll(template)) {
    if (!match[1].includes('${')) continue;
    const pattern = new RegExp(`^${match[1].split(/\$\{[^}]*\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    for (const file of files) if (pattern.test(file)) into.add(file);
  }
}

/** The quiz's own image files, and those its questions mention only in authoring data. */
async function quizResult(directory: string, quizId: string, summary: BuiltQuizSummary & { usedFiles: string[] }): Promise<QuizResult> {
  const own = path.join(directory, 'assets');
  const files = (await fs.readdir(own, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && imageFile.test(entry.name)).map((entry) => entry.name).sort();
  const used = new Set(summary.usedFiles.filter((file) => path.dirname(file) === own).map((file) => path.basename(file)));
  const authoring = new Set<string>();
  for (const name of ['quiz.json', 'manifest.json']) {
    const json = await readJson(path.join(directory, name));
    if (json) namesIn(JSON.stringify(json), files, used);
  }
  const questionDirectory = path.join(directory, 'questions');
  for (const file of (await fs.readdir(questionDirectory).catch(() => [])).filter((name) => name.endsWith('.json'))) {
    const question = await readJson(path.join(questionDirectory, file));
    if (!question) continue;
    if (question.dynamic) namesIn(JSON.stringify(question.dynamic), files, used);
    for (const key of authoringOnlyKeys) if (question[key] !== undefined) namesIn(JSON.stringify(question[key]), files, authoring);
  }
  const remove = files.filter((name) => !used.has(name));
  let removeBytes = 0;
  for (const name of remove) removeBytes += (await fs.stat(path.join(own, name))).size;
  return {
    relative: path.relative(root, directory), questions: summary.questionCount, reviewed: summary.reviewedCount,
    kept: files.filter((name) => used.has(name)), remove, removeBytes, authoringOnly: remove.filter((name) => authoring.has(name)),
  };
}

const results: QuizResult[] = [];
let quizCount = 0;
const catalog = await scanContentV3Tree(root, async (directory, quizId) => {
  const built = await buildQuizContent(directory, quizId);
  const summary = {
    contentHash: built.contentHash, earlierHashes: built.earlierHashes, contentBytes: built.content.byteLength, questionCount: built.questionCount,
    reviewedCount: built.reviewedCount, missingAssets: built.missingAssets, usedFiles: built.assets.map((asset) => asset.file),
  };
  const relative = path.relative(root, directory);
  if (!topicPrefix || relative.startsWith(topicPrefix)) {
    quizCount += 1;
    if (summary.questionCount > 0 && summary.reviewedCount === summary.questionCount) {
      if (summary.missingAssets.length) console.warn(`${relative}: skipped, ${summary.missingAssets.length} referenced image(s) missing`);
      else results.push(await quizResult(directory, quizId, summary));
    }
  }
  return summary;
});

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const affected = results.filter((result) => result.remove.length);
const totalFiles = affected.reduce((sum, result) => sum + result.remove.length, 0);
const totalBytes = affected.reduce((sum, result) => sum + result.removeBytes, 0);
const authoringOnly = affected.reduce((sum, result) => sum + result.authoringOnly.length, 0);

if (apply) {
  for (const result of affected) for (const name of result.remove) {
    const from = path.join(root, result.relative, 'assets', name);
    const to = path.join(backupRoot, result.relative, 'assets', name);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
    if ((await fs.stat(to)).size !== (await fs.stat(from)).size) throw new Error(`Backup of ${from} did not verify`);
    await fs.rm(from);
  }
}

const lines = [
  `# V3 unused image cleanup (${apply ? 'applied' : 'dry run'})`, '',
  `Root: ${root}`, apply ? `Backup: ${backupRoot}` : '', '',
  `- Quizzes scanned: ${quizCount}`,
  `- Fully reviewed (Static + Dynamic): ${results.length}`,
  `- Quizzes with unused images: ${affected.length}`,
  `- Images ${apply ? 'removed' : 'to remove'}: ${totalFiles} (${mb(totalBytes)})`,
  `- Of those, mentioned only in authoring data (source extraction, review history, AI): ${authoringOnly}`,
  ...(catalog.problems.length ? ['', '## Folder problems', ...catalog.problems.map((problem) => `- ${problem}`)] : []),
  '', '## Per quiz', '',
  '| Quiz | Questions | Kept | Remove | Size |', '| --- | ---: | ---: | ---: | ---: |',
  ...affected.map((result) => `| ${result.relative} | ${result.questions} | ${result.kept.length} | ${result.remove.length} | ${mb(result.removeBytes)} |`),
  '', '## Files', '',
  ...affected.flatMap((result) => [`### ${result.relative}`, ...result.remove.map((name) => `- ${name}${result.authoringOnly.includes(name) ? ' (authoring data only)' : ''}`), '']),
];
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, lines.filter((line, index) => line || lines[index - 1]).join('\n'), 'utf8');
console.log(lines.slice(0, 12).filter(Boolean).join('\n'));
console.log(`Report: ${reportPath}`);
