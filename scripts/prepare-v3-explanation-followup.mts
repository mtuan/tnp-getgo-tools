import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
const destination = path.join(root, 'followup');
const inventory = JSON.parse(await fs.readFile(path.join(root, 'inventory.json'), 'utf8'));
const applied = JSON.parse(await fs.readFile(path.join(root, 'applied.json'), 'utf8'));
const decisions = new Map<string, any>(applied.map((item: any) => [item.filePath, item]));
const batches: any[] = [];
const snapshots: Record<string, string> = {};
await fs.mkdir(destination, { recursive: true });
if (await fs.access(path.join(destination, 'inventory.json')).then(() => true, () => false))
  throw new Error('Follow-up inventory already exists; preserve the original checkpoint.');
for (const batch of inventory) {
  const questions = [];
  const previousReviews = [];
  for (const question of batch.questions) {
    const previous = decisions.get(question.filePath);
    if (!previous) throw new Error(`First review is incomplete: ${question.filePath}`);
    const flagged = previous.error || previous.dynamicError || previous.staticError
      || previous.staticDecision === 'blocked' || previous.dynamicDecision === 'blocked';
    if (!flagged) continue;
    if (previous.error?.includes('changed after backup')) continue;
    const bytes = await fs.readFile(question.filePath, 'utf8');
    snapshots[question.filePath] = bytes;
    questions.push({ ...question, hash: createHash('sha256').update(bytes).digest('hex'),
      record: JSON.parse(bytes), alreadyChanged: previous.changed });
    previousReviews.push(previous);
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
