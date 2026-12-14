import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.env.REVIEW_OUTPUT ?? '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
const onlySyncErrors = process.argv.includes('--sync-errors');
const partial = process.argv.includes('--partial');
const destination = process.env.REVIEW_FOLLOWUP_OUTPUT ?? path.join(root, 'followup');
const inventory = JSON.parse(await fs.readFile(path.join(root, 'inventory.json'), 'utf8'));
const applied = JSON.parse(await fs.readFile(path.join(root, 'applied.json'), 'utf8'));
const decisions = new Map<string, any>(applied.map((item: any) => [item.filePath, item]));
const excluded = new Set<string>(process.env.REVIEW_EXCLUDE_REPORT
  ? JSON.parse(await fs.readFile(process.env.REVIEW_EXCLUDE_REPORT, 'utf8'))
    .map((item: { filePath: string }) => item.filePath)
  : []);
const batches: any[] = [];
const snapshots: Record<string, string> = {};
await fs.mkdir(destination, { recursive: true });
if (await fs.access(path.join(destination, 'inventory.json')).then(() => true, () => false))
  throw new Error('Follow-up inventory already exists; preserve the original checkpoint.');
for (const batch of inventory) {
  const questions = [];
  const previousReviews = [];
  const earlier = await fs.readFile(path.join(root, 'reviews', batch.key + '.json'), 'utf8')
    .then(JSON.parse).catch(() => null);
  for (const question of batch.questions) {
    const previous = decisions.get(question.filePath);
    if (excluded.has(question.filePath) || (!previous && partial)) continue;
    if (!previous) throw new Error(`First review is incomplete: ${question.filePath}`);
    const flagged = previous.error || previous.dynamicError || previous.staticError
      || previous.staticDecision === 'blocked' || previous.dynamicDecision === 'blocked';
    if (!flagged || (onlySyncErrors && (!previous.dynamicError || previous.changed.length))) continue;
    if (previous.error?.includes('changed after backup')) continue;
    const bytes = await fs.readFile(question.filePath, 'utf8');
    if (onlySyncErrors && createHash('sha256').update(bytes).digest('hex') !== question.hash) continue;
    snapshots[question.filePath] = bytes;
    questions.push({ ...question, hash: createHash('sha256').update(bytes).digest('hex'),
      record: JSON.parse(bytes), alreadyChanged: previous.changed });
    const proposal = earlier?.output?.reviews?.find((item: { id: string }) => item.id === question.id);
    previousReviews.push({ ...previous, proposal });
  }
  if (questions.length) batches.push({ ...batch, questions, previousReviews });
}
const snapshotPath = path.join(destination, 'before-bytes.json');
await fs.writeFile(snapshotPath, JSON.stringify(snapshots));
const verified = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
for (const [filename, bytes] of Object.entries(snapshots)) {
  if (verified[filename] !== bytes || await fs.readFile(filename, 'utf8') !== bytes)
    throw new Error(`Snapshot mismatch: ${filename}`);
}
await fs.writeFile(path.join(destination, 'inventory.json'), JSON.stringify(batches, null, 2));
console.log(JSON.stringify({ questions: Object.keys(snapshots).length, batches: batches.length, destination }));
