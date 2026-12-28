import assert from 'node:assert/strict';
import test from 'node:test';
import { copyOriginField, originFieldLocation, originStaticDifferences, replaceManagerStaticFromOrigin } from '../src/features/quiz-editor/domain/static-dynamic-origin.js';
import { replaceStaticFromOrigin } from '../scripts/check-v3-static-dynamic-origin.mts';
import { acceptDynamicOrigin, acceptDynamicOriginForAll } from '../src/features/topics/pages/quiz-manager/origin-mismatch-actions.js';

const formatChoice = (_answer: object, value: unknown) => value;

const stored: any = {
  schemaVersion: 2, id: 'q1', order: 0, type: 'competition-question', status: 'reviewed',
  reviewStages: { static: true, dynamic: true },
  text: { en: 'Old question', vi: 'Câu hỏi cũ' }, assets: ['asset:old.png'],
  answer: { type: 'text_choice', choices: { A: '1', B: '2' }, correct: 'A' },
  explanation: { en: 'Old explanation', vi: 'Lời giải cũ', images: [] },
};

const staticRecord: any = {
  question_no: 1, category: undefined, text_en: stored.text.en, text_vn: stored.text.vi,
  image_datas: stored.assets, answer: stored.answer, explanation: stored.explanation,
};

const dynamic: any = {
  question_no: 1, category: 'Part A', text_en: 'New question', text_vn: 'Câu hỏi mới',
  image_datas: ['asset:new.png?width=20'],
  answer: { type: 'choice', choices: { A: '1', B: '2' }, correct: 'B' },
  explanation: { en: 'Detailed explanation', vi: 'Lời giải chi tiết', images: [] },
};

test('reports content, category, answer, asset and explanation differences', () => {
  const paths = originStaticDifferences(dynamic, staticRecord, formatChoice).map(item => item.path);
  assert(paths.includes('text_en'));
  assert(paths.includes('images'));
  assert(paths.includes('answer.correct'));
  assert(paths.includes('category'));
  assert(paths.some(path => path.startsWith('explanation.')));
});

test('reports a dynamic Vietnamese prompt missing from static data', () => {
  const withoutVietnamese = { ...staticRecord, text_vn: undefined };
  const paths = originStaticDifferences(dynamic, withoutVietnamese, formatChoice).map(item => item.path);
  assert(paths.includes('text_vn'));
});

test('replaces stored static fields while preserving dynamic authoring data', () => {
  const withDynamic = { ...stored, dynamic: { paramsGeneratorTs: '() => ({})' } };
  const next = replaceStaticFromOrigin(withDynamic, dynamic);
  assert.deepEqual(next.text, { en: 'New question', vi: 'Câu hỏi mới' });
  assert.deepEqual(next.assets, ['asset:new.png?width=20']);
  assert.equal(next.answer.correct, 'B');
  assert.equal(next.explanation?.en, 'Detailed explanation');
  assert.deepEqual(next.dynamic, withDynamic.dynamic);
  assert.deepEqual(next.reviewStages, { static: false, dynamic: true });
  assert.equal(next.status, 'pending');
});

test('prepares a reviewable manager-record fix without changing dynamic code', () => {
  const manager: any = {
    ...staticRecord,
    status: 'verified',
    reviewStages: { static: true, dynamic: true },
    advancedDynamic: { originParamsTs: '{}' },
  };
  const next = replaceManagerStaticFromOrigin(manager, dynamic);
  assert.equal(next.text_en, dynamic.text_en);
  assert.equal(next.explanation.en, dynamic.explanation.en);
  assert.deepEqual(next.advancedDynamic, manager.advancedDynamic);
  assert.deepEqual(next.reviewStages, { static: false, dynamic: true });
  assert.equal(next.status, undefined);
});

test('accepting dynamic preserves a static history checkpoint before marking a fixed template reviewed', async () => {
  const saves: any[] = [];
  const manager: any = {
    ...staticRecord,
    reviewStages: { static: true, dynamic: false },
    advancedDynamic: { originParamsTs: '{}' },
  };
  const saved = await acceptDynamicOrigin({
    record: manager,
    origin: dynamic,
    trulyDynamic: false,
    save: async record => {
      saves.push(structuredClone(record));
      return record;
    },
  });
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[0].reviewStages, { static: false, dynamic: false });
  assert.deepEqual(saves[1].reviewStages, { static: true, dynamic: true });
  assert.deepEqual(saved.reviewStages, { static: true, dynamic: true });
});

test('accepting dynamic does not auto-review genuinely dynamic code', async () => {
  const manager: any = {
    ...staticRecord,
    reviewStages: { static: true, dynamic: false },
    advancedDynamic: { originParamsTs: '{ n: 1 }' },
  };
  const saved = await acceptDynamicOrigin({
    record: manager,
    origin: dynamic,
    trulyDynamic: true,
    save: async record => record,
  });
  assert.deepEqual(saved.reviewStages, { static: true, dynamic: false });
});

test('accepting dynamic for all questions saves checkpoints and reviewed results in two batches', async () => {
  const batches: any[][] = [];
  const fixed: any = { ...staticRecord, reviewStages: { static: true, dynamic: false }, advancedDynamic: { originParamsTs: '{}' } };
  const truly: any = { ...fixed, question_no: 2, reviewStages: { static: true, dynamic: false } };
  const { saved } = await acceptDynamicOriginForAll({
    items: [
      { record: fixed, origin: dynamic, trulyDynamic: false },
      { record: truly, origin: { ...dynamic, question_no: 2 }, trulyDynamic: true },
    ],
    saveMany: async records => {
      batches.push(structuredClone(records));
      return records;
    },
  });
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[0].map(record => record.reviewStages), [
    { static: false, dynamic: false }, { static: false, dynamic: false }]);
  assert.deepEqual(saved.map(record => record.reviewStages), [
    { static: true, dynamic: true }, { static: true, dynamic: false }]);
});

test('maps difference paths to the persisted field they belong to', () => {
  assert.deepEqual(originFieldLocation('images'), ['image_datas']);
  assert.deepEqual(originFieldLocation('answer.choices.B.value'), ['answer', 'choices', 'B']);
  assert.deepEqual(originFieldLocation('answer.type'), ['answer']);
  assert.deepEqual(originFieldLocation('answer.correct'), ['answer', 'correct']);
  assert.deepEqual(originFieldLocation('explanation.vi'), ['explanation', 'vi']);
});

test('copies exactly one field from Dynamic and leaves the others on Static', () => {
  const next = copyOriginField(staticRecord, dynamic, 'answer.correct');
  assert.equal(next.answer.correct, 'B');
  assert.equal(next.answer.type, staticRecord.answer.type);
  assert.equal(next.text_en, staticRecord.text_en);
  assert.deepEqual(copyOriginField(staticRecord, dynamic, 'images').image_datas, dynamic.image_datas);
  assert.equal(copyOriginField({ ...staticRecord, explanation: 'plain' }, dynamic, 'explanation.en').explanation.en,
    'Detailed explanation');
});
