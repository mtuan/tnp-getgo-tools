import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { questionHasDynamicParams } from '../src/features/quiz-editor/domain/question-dynamics.js';
import { questionService } from '../src/features/quiz-editor/components/question-service.js';
import { contentV2QuestionSchema } from '../src/features/topics/domain/content-v2.js';
import { withContentDataset } from '../src/features/topics/repository/content-source.js';
import { loadContentV2Topic, loadContentV2Quiz, saveContentV2Question } from '../src/features/topics/repository/content-v2-repository.js';

const root = path.resolve('../tnp-getgo-quizzes');
const output = process.env.REVIEW_OUTPUT ?? '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
const inventory = JSON.parse(await fs.readFile(path.join(output, 'inventory.json'), 'utf8'));
const preview = process.argv.includes('--preview');
const appliedPath = path.join(output, preview ? 'preview.json' : 'applied.json');
const applied: any[] = preview ? [] : await fs.readFile(appliedPath, 'utf8').then(JSON.parse).catch(() => []);
const seen = new Set(applied.map(item => item.filePath));
const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0 };
const summary = { parameterizedValues: [], explanation: 'Age-appropriate explanation review', assumptions: [], warnings: [], confidence: 1 };
const proposal = (dynamic: any) => ({ ...dynamic, ...summary });
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const inlineAssets = (text = '') => [...text.matchAll(/!\[[^\]]*\]\((asset:[^)]+)\)/g)].map(match => match[1]).sort();
// The authoring renderer sometimes formats the same minus or apostrophe
// differently. Reuse its spelling in a newly proposed Static explanation.
const comparableTypography = (value: unknown) => typeof value === 'string'
  ? value.replace(/[−]/g, '-').replace(/[’]/g, "'")
  : value;
const editFields = new Set(['explanation', 'staticReviewHistory', 'dynamic', 'reviewStages', 'status', 'aiResponse', 'aiFixHistory']);
const unrelatedFields = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !editFields.has(key)));

async function backupAndVerify(file: string, bytes: string) {
  const snapshot = path.join(output, 'originals', path.relative(path.join(root, 'content-v3'), file));
  await fs.mkdir(path.dirname(snapshot), { recursive: true });
  await fs.writeFile(snapshot, bytes, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (await fs.readFile(snapshot, 'utf8') !== bytes)
    throw new Error(`Snapshot does not match ${file}`);
}


async function applyReviews() {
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
      } else if (item.answerConflict || item.staticDecision === 'blocked') {
        result.error = (item.answerConflict ? 'Answer conflict: ' : 'Needs review: ') + item.reason;
      } else {
        const current = JSON.parse(currentBytes);
        const next = structuredClone(current);
        const reviewed = current.status === 'reviewed';
        next.reviewStages ??= { static: reviewed, dynamic: reviewed };
        const languages = (batch.quiz.supportedLanguages ?? ['en', 'vi']) as Array<'en' | 'vi'>;
        if (item.staticDecision === 'change' && !target.alreadyChanged?.includes('static')) {
          if (languages.some(language => !String(language === 'en' ? item.staticEn ?? '' : item.staticVi ?? '').trim())) {
            result.staticError = 'Missing supported-language explanation';
          } else if (languages.some(language => !isDeepStrictEqual(
            inlineAssets(current.explanation?.[language]),
            inlineAssets(language === 'en' ? item.staticEn : item.staticVi),
          ))) {
            result.staticError = 'Static proposal changes explanation image references';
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
        const fixed = current.dynamic && !questionHasDynamicParams(current.dynamic);
        const dynamicSource = fixed && result.changed.includes('static')
          ? `() => (${JSON.stringify(next.explanation)})`
          : item.dynamicDecision === 'change' ? item.dynamicSource?.trim() : undefined;
        const requiresSync = current.dynamic && result.changed.includes('static') && !target.alreadyChanged?.includes('dynamic');
        if (requiresSync && !dynamicSource) result.dynamicError = item.reason || 'Missing Dynamic explanation candidate';
        if (current.dynamic && dynamicSource && !result.staticError && !target.alreadyChanged?.includes('dynamic')) {
          try {
            const candidate = { ...current, question_no: Number(current.id.replace(/^q/, '')),
              text_en: current.text.en, text_vn: current.text.vi, image_datas: current.assets, explanation: next.explanation,
              advancedDynamic: { ...current.dynamic, explanationGeneratorTs: dynamicSource } };
            const build = await questionService.buildDynamic(candidate);
            const sourceContent = JSON.stringify([current.text, current.answer]);
            const decimalDigitsObjective = /decimal|thập phân/i.test(JSON.stringify(current.text))
              && /digit|chữ số/i.test(JSON.stringify(current.text));
            const sharedCode = batch.quiz.sharedCode ?? '';
            const original = (await questionService.generateDynamic(candidate, true, sharedCode)).question;
            const expected = next.explanation ?? {};
            if (result.changed.includes('static') && languages.every(language =>
              expected[language]?.trim()
              && comparableTypography(original.explanation?.[language]) === comparableTypography(expected[language]),
            )) {
              for (const language of languages) expected[language] = original.explanation?.[language];
            }
            if (languages.some(language => !expected[language]?.trim() || original.explanation?.[language] !== expected[language])
              || !isDeepStrictEqual(original.explanation?.images ?? [], expected.images ?? [])) {
              result.renderedOrigin = original.explanation;
              throw new Error('Original Dynamic explanation does not exactly match Static.');
            }
            for (let sample = 0; sample < (fixed ? 1 : 31); sample++) {
              const generated = sample === 0 ? original : (await questionService.generateDynamic(candidate, false, sharedCode)).question;
              const explanation = generated.explanation;
              const rendered = JSON.stringify(explanation);
              const unexplainedLongDecimal = (rendered?.match(/\d+[.,]\d{9,}/g) ?? [])
                .some((value: string) => !sourceContent.includes(value));
              if (!rendered || /\b(?:NaN|Infinity)\b/.test(rendered)
                || (!decimalDigitsObjective && unexplainedLongDecimal)) throw new Error('Invalid or long-decimal explanation');
              if (!explanation || languages.some(language => !String(explanation[language] ?? '').trim()))
                throw new Error('Missing explanation locale');
              if (generated.answer?.choices && languages.some(language => {
                const answerLabel = /(?:The answer is |Đáp án là )([A-Z])(?:[. (]|$)/.exec(String(explanation[language]))?.[1];
                return answerLabel && answerLabel !== generated.answer.correct;
              })) throw new Error('Explanation names the wrong choice in a sampled variant');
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
            next.dynamic = { ...current.dynamic, explanationGeneratorTs: dynamicSource, compiledJs: build.compiledJs };
            next.aiFixHistory = [...history, { changes: [{ field: 'explanationGeneratorTs', source: dynamicSource, reason: item.reason }],
              staticQuestionChanges: [], explanation: item.reason, warnings: item.limitations, summary, proposal: proposal(next.dynamic),
              generatedAt: now, model: fixed ? 'static-explanation-copy' : 'codex-cli-explanation-review', usage, request: { scope: 'Bulk V3 explanation review', batch: batch.key } }];
            next.reviewStages.dynamic = false;
            result.changed.push('dynamic');
          } catch (cause) { result.dynamicError = String(cause); }
        }
        if (requiresSync && result.dynamicError) {
          result.error = 'Held Static change so the two versions stay in sync.';
          result.changed = [];
        }
        if (result.changed.length) {
          next.status = 'pending';
          const parsed = contentV2QuestionSchema.safeParse(next);
          if (!parsed.success || !isDeepStrictEqual(unrelatedFields(parsed.data), unrelatedFields(current))) {
            result.error = 'Validation would change fields outside the explanation scope.';
            result.changed = [];
          }
        }
        if (result.changed.length && !preview) {
          await backupAndVerify(target.filePath, currentBytes);
          const publishState = path.resolve(path.dirname(target.filePath), '..', 'publish-state.json');
          const publishSnapshot = path.join(output, 'originals', path.relative(path.join(root, 'content-v3'), publishState));
          if (!await fs.access(publishSnapshot).then(() => true, () => false)) {
            const bytes = await fs.readFile(publishState, 'utf8').catch((error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT') throw error;
            });
            if (bytes !== undefined) await backupAndVerify(publishState, bytes);
          }
          if (await fs.readFile(target.filePath, 'utf8') !== currentBytes)
            throw new Error(`Question changed during validation: ${target.filePath}`);
          const topic = await loadContentV2Topic(root, current.topicId ?? batch.quiz.topicId);
          const quiz = await loadContentV2Quiz(root, topic.id, batch.quiz.id);
          await saveContentV2Question(root, topic, quiz, next);
          const savedBytes = await fs.readFile(target.filePath, 'utf8');
          const saved = JSON.parse(savedBytes);
          if (!isDeepStrictEqual(unrelatedFields(saved), unrelatedFields(current)))
            throw new Error(`Fields outside the explanation scope changed unexpectedly: ${target.filePath}`);
          if (current.dynamic && ['paramsGeneratorTs', 'originParamsTs', 'questionGeneratorTs'].some(key => saved.dynamic?.[key] !== current.dynamic[key]))
            throw new Error(`Dynamic question logic changed unexpectedly: ${target.filePath}`);
          if (result.changed.includes('static') && (!saved.staticReviewHistory?.length || saved.reviewStages.static !== false)) throw new Error('Static history verification failed');
          if (result.changed.includes('dynamic') && (!saved.aiFixHistory?.length || saved.reviewStages.dynamic !== false)) throw new Error('Dynamic history verification failed');
          result.savedHash = digest(savedBytes);
        }
      }
      seen.add(target.filePath);
      applied.push(result);
      const report = appliedPath + '.' + process.pid + '.tmp';
      await fs.writeFile(report, JSON.stringify(applied, null, 2));
      await fs.rename(report, appliedPath);
      console.log(JSON.stringify(result));
    }
  }
}

await (preview ? applyReviews() : withContentDataset(root, 'v3', applyReviews));
