import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { questionService } from '../src/features/quiz-editor/components/question-service.js';
import { withContentDataset } from '../src/features/topics/repository/content-source.js';
import { loadContentV2Topic, loadContentV2Quiz, saveContentV2Question } from '../src/features/topics/repository/content-v2-repository.js';

const root = path.resolve('../tnp-getgo-quizzes');
const output = process.env.REVIEW_OUTPUT ?? '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
const inventory = JSON.parse(await fs.readFile(path.join(output, 'inventory.json'), 'utf8'));
const appliedPath = path.join(output, 'applied.json');
const applied: any[] = await fs.readFile(appliedPath, 'utf8').then(JSON.parse).catch(() => []);
const seen = new Set(applied.map(item => item.filePath));
const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 };
const summary = { parameterizedValues: [], explanation: 'Age-appropriate explanation review', assumptions: [], warnings: [], confidence: 1 };
const proposal = (dynamic: any) => ({ ...dynamic, ...summary });
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

for (const batch of inventory) {
  const review = await fs.readFile(path.join(output, 'reviews', batch.key + '.json'), 'utf8').then(JSON.parse).catch(() => null);
  if (!review) continue;
  for (const item of review.output.reviews) {
    const target = batch.questions.find((question: any) => question.id === item.id);
    if (!target || seen.has(target.filePath)) continue;
    const result: any = { filePath: target.filePath, batch: batch.key, id: item.id, reason: item.reason, limitations: item.limitations,
      staticDecision: item.staticDecision, dynamicDecision: item.dynamicDecision, changed: [] };
    const currentBytes = await fs.readFile(target.filePath, 'utf8');
    if (digest(currentBytes) !== target.hash) {
      result.error = 'Question changed after backup/inventory; preserved newer edits.';
    } else if (item.answerConflict && item.staticDecision !== 'change' && item.dynamicDecision !== 'change') {
      result.error = 'Answer conflict: ' + item.reason;
    } else {
      const current = JSON.parse(currentBytes);
      const next = structuredClone(current);
      const reviewed = current.status === 'reviewed';
      next.reviewStages = current.reviewStages ?? { static: reviewed, dynamic: reviewed };
      if (item.staticDecision === 'change' && !target.alreadyChanged?.includes('static')) {
        const languages = (batch.quiz.supportedLanguages ?? ['en', 'vi']) as string[];
        if (languages.some(language => !String(language === 'en' ? item.staticEn ?? '' : item.staticVi ?? '').trim())) {
          result.staticError = 'Missing supported-language explanation';
        } else {
          const explanation = { ...current.explanation };
          for (const language of languages) explanation[language] = language === 'en' ? item.staticEn : item.staticVi;
          if (JSON.stringify(explanation) !== JSON.stringify(current.explanation)) {
            next.explanation = explanation;
            next.reviewStages.static = false;
            result.changed.push('static');
          }
        }
      }
      if (item.dynamicDecision === 'change' && !target.alreadyChanged?.includes('dynamic') && current.dynamic && item.dynamicSource?.trim()
        && item.dynamicSource.trim() !== current.dynamic.explanationGeneratorTs.trim()) {
        try {
          const candidate = { ...current, question_no: Number(current.id.replace(/^q/, '')),
            advancedDynamic: { ...current.dynamic, explanationGeneratorTs: item.dynamicSource } };
          const build = await questionService.buildDynamic(candidate);
          const sourceContent = JSON.stringify([current.text, current.answer]);
          const decimalDigitsObjective = /decimal|thập phân/i.test(JSON.stringify(current.text))
            && /digit|chữ số/i.test(JSON.stringify(current.text));
          for (let sample = 0; sample < 31; sample++) {
            const generated: any = await questionService.generateDynamic(candidate, sample === 0, batch.quiz.sharedCode ?? '');
            const explanation = generated.question.explanation;
            const rendered = typeof explanation === 'string' ? explanation : JSON.stringify(explanation);
            const unexplainedLongDecimal = (rendered?.match(/\d+[.,]\d{9,}/g) ?? [])
              .some((value: string) => !sourceContent.includes(value));
            if (!rendered || /\b(?:NaN|Infinity)\b/.test(rendered)
              || (!decimalDigitsObjective && unexplainedLongDecimal)) throw new Error('Invalid or long-decimal explanation');
            if (!explanation || (batch.quiz.supportedLanguages ?? ['en', 'vi']).some((language: string) => !String(explanation[language] ?? '').trim()))
              throw new Error('Missing explanation locale');
          }
          const now = new Date().toISOString();
          const baselineAt = new Date(Date.parse(now) - 1).toISOString();
          next.aiResponse ??= { proposal: proposal(current.dynamic), model: 'review-baseline', request: { purpose: 'Exact pre-review dynamic source' }, generatedAt: baselineAt, usage };
          const history = next.aiFixHistory ?? [];
          const last = history.at(-1)?.proposal ?? next.aiResponse.proposal;
          if (last.explanationGeneratorTs !== current.dynamic.explanationGeneratorTs) history.push({
            changes: [], staticQuestionChanges: [], explanation: 'Capture current source before explanation review', warnings: [], summary,
            proposal: proposal(current.dynamic), model: 'review-baseline', generatedAt: baselineAt, usage,
          });
          next.dynamic = { ...current.dynamic, explanationGeneratorTs: item.dynamicSource, compiledJs: build.compiledJs };
          next.aiFixHistory = [...history, { changes: [{ field: 'explanationGeneratorTs', source: item.dynamicSource, reason: item.reason }],
            staticQuestionChanges: [], explanation: item.reason, warnings: item.limitations, summary, proposal: proposal(next.dynamic),
            generatedAt: now, model: 'codex-cli-explanation-review', usage, request: { scope: 'Bulk V3 explanation review', batch: batch.key } }];
          next.dynamicValidation = { status: 'passed' };
          next.reviewStages.dynamic = false;
          result.changed.push('dynamic');
        } catch (cause) { result.dynamicError = String(cause); }
      }
      if (result.changed.length) {
        next.status = 'pending';
        await withContentDataset(root, 'v3', async () => {
          const topic = await loadContentV2Topic(root, current.topicId ?? batch.quiz.topicId);
          const quiz = await loadContentV2Quiz(root, topic.id, batch.quiz.id);
          await saveContentV2Question(root, topic, quiz, next);
        });
        const saved = JSON.parse(await fs.readFile(target.filePath, 'utf8'));
        if (result.changed.includes('static') && (!saved.staticReviewHistory?.length || saved.reviewStages.static !== false)) throw new Error('Static history verification failed');
        if (result.changed.includes('dynamic') && (!saved.aiFixHistory?.length || saved.reviewStages.dynamic !== false)) throw new Error('Dynamic history verification failed');
      }
    }
    seen.add(target.filePath);
    applied.push(result);
    await fs.writeFile(appliedPath, JSON.stringify(applied, null, 2));
    console.log(JSON.stringify(result));
  }
}
