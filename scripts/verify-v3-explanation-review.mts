import { promises as fs } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { withContentDataset } from '../src/features/topics/repository/content-source.js';
import { loadContentV2Topic, loadContentV2Quiz, saveContentV2Question } from '../src/features/topics/repository/content-v2-repository.js';
const directory = process.env.REVIEW_OUTPUT ?? '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
const inventory = JSON.parse(await fs.readFile(path.join(directory, 'inventory.json'), 'utf8'));
const original = new Map<string, any>(inventory.flatMap((batch: any) => batch.questions.map((question: any) => [question.filePath, question.record])));
const applied = JSON.parse(await fs.readFile(path.join(directory, 'applied.json'), 'utf8'));
const summary = { reviewed: applied.length, changedQuestions: 0, staticChanges: 0, dynamicChanges: 0, unresolved: [] as any[], historyTimestampRepairs: [] as string[] };
for (const item of applied) {
  if (item.error || item.dynamicError || item.staticError || item.staticDecision === 'blocked' || item.dynamicDecision === 'blocked') summary.unresolved.push(item);
  if (!item.changed.length) continue;
  summary.changedQuestions++;
  const old = original.get(item.filePath);
  const current = JSON.parse(await fs.readFile(item.filePath, 'utf8'));
  for (const key of ['text', 'answer', 'assets', 'category', 'sourceContent', 'reference'])
    assert.deepEqual(current[key], old[key], `${item.filePath}: changed ${key}`);
  assert.deepEqual(current.explanation?.images ?? [], old.explanation?.images ?? [], `${item.filePath}: changed explanation artwork`);
  for (const key of ['paramsGeneratorTs', 'questionGeneratorTs', 'originParamsTs'])
    assert.equal(current.dynamic?.[key], old.dynamic?.[key], `${item.filePath}: changed ${key}`);
  if (item.changed.includes('static')) {
    summary.staticChanges++;
    assert.equal(current.reviewStages.static, false);
    assert.deepEqual(current.staticReviewHistory.at(-1).after.explanation, current.explanation);
    assert.deepEqual(current.staticReviewHistory.at(-1).before.explanation ?? {}, old.explanation ? { ...old.explanation, images: old.explanation.images ?? [] } : {});
  }
  if (item.changed.includes('dynamic')) {
    summary.dynamicChanges++;
    assert.equal(current.reviewStages.dynamic, false);
    assert.equal(current.aiFixHistory.at(-1).proposal.explanationGeneratorTs, current.dynamic.explanationGeneratorTs);
    const revisions = [current.aiResponse, ...current.aiFixHistory];
    assert.ok(revisions.some(revision => revision.proposal.explanationGeneratorTs === old.dynamic.explanationGeneratorTs));
    if (current.aiResponse.model === 'review-baseline' && current.aiFixHistory.some((item: any) => item.generatedAt === current.aiResponse.generatedAt))
      summary.historyTimestampRepairs.push(item.filePath);
  }
}
if (process.argv.includes('--repair-history-timestamps')) {
  const repository = path.resolve('../tnp-getgo-quizzes');
  for (const filePath of summary.historyTimestampRepairs) {
    const question = JSON.parse(await fs.readFile(filePath, 'utf8'));
    question.aiResponse.generatedAt = new Date(Date.parse(question.aiResponse.generatedAt) - 1).toISOString();
    const batch = inventory.find((batch: any) => batch.questions.some((item: any) => item.filePath === filePath));
    await withContentDataset(repository, 'v3', async () => {
      const topic = await loadContentV2Topic(repository, batch.quiz.topicId);
      const quiz = await loadContentV2Quiz(repository, topic.id, batch.quiz.id);
      await saveContentV2Question(repository, topic, quiz, question);
    });
  }
}
await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, unresolved: summary.unresolved.length, historyTimestampRepairs: summary.historyTimestampRepairs.length }));
