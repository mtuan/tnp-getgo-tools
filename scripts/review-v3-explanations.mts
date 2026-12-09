import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { CodexCliAiProvider } from '../src/features/ai/main/codex-cli-ai.js';
import { discoverContentV3Folders } from '../src/features/topics/repository/content-v3-folder-discovery.js';

const workspace = process.cwd();
const root = path.resolve(workspace, '../tnp-getgo-quizzes/content-v3');
const output = process.env.REVIEW_OUTPUT ?? '/Users/tuanma/Library/Application Support/GetGo Tools/backups/v3-explanation-review-20261208';
await fs.mkdir(path.join(output, 'reviews'), { recursive: true });
const skill = await fs.readFile(path.join(workspace, '.codex/skills/getgo-convert-static-quiz/SKILL.md'), 'utf8');
const index = await discoverContentV3Folders(root);
const schema = {
  type: 'object', additionalProperties: false, required: ['reviews'], properties: {
    reviews: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['id', 'staticDecision', 'dynamicDecision', 'staticEn', 'staticVi', 'dynamicSource', 'reason', 'answerConflict', 'limitations'],
      properties: {
        id: { type: 'string' }, staticDecision: { enum: ['keep', 'change', 'blocked'] }, dynamicDecision: { enum: ['keep', 'change', 'blocked', 'absent'] },
        staticEn: { type: ['string', 'null'] }, staticVi: { type: ['string', 'null'] }, dynamicSource: { type: ['string', 'null'] },
        reason: { type: 'string' }, answerConflict: { type: 'boolean' }, limitations: { type: 'array', items: { type: 'string' } },
      },
    } },
  },
};
const instruction = `Review every supplied question's STATIC explanation and DYNAMIC explanation code using the supplied latest skill and owning topic grade/age. This administrator explicitly authorizes reviewing already-reviewed and image-dependent questions. Return an explicit decision for EVERY id. Preserve good explanations. Change only if materially clearer, correct, age-appropriate, or missing. Never change prompt, choices, answer, parameter generator, original parameters, assets or random bounds. Do not generate a new problem.
Use common student-level words; for grades below 3 avoid negative intermediate values, advanced geometry/algebra/modulo, zero-based indexing, vectors, magnitude, squared distance. Prefer grouping, cancellation, direct comparisons, whole-group scaling, and whole numbers to fractional rates or recurring decimals. Use exact fractions only when genuinely necessary and appropriate to grade. Never round a repeating decimal and thereby alter the mathematics. Explain independently testable options with their calculations when useful, not pointless numeric distractor commentary. Never hard-code option letters in dynamic explanations when answers shuffle: identify choices by meaning or derive labels from the actual generated answer.
Independently solve/check each question against its stored correct answer. If the answer itself is wrong or source/image evidence is insufficient, set answerConflict/blocked with concrete limitations; do not fabricate a proof for that answer. Inspect referenced source assets when necessary; absolute quiz asset directories and image paths are supplied. Do not claim a diagram fact without evidence. Keep both supported languages equivalent and preserve explanation images (only prose is returned).
For Dynamic, inspect ALL existing parameter, question and origin code. Return ONLY replacement explanationGeneratorTs when needed, using exactly the existing params and documented QB methods. It must work for every generated case, including boundaries. Never use an origin-only branch, source literal operands, a new random fact or an unrelated reconstruction. Use QB.fmt and QB.maths.calc for displayed calculations. Keep explanation concise with readable steps/bullets, no long decimal expansions. End with the actual derived answer. If existing params do not retain facts necessary for a reliable explanation, report blocked rather than guessing or modifying params. If no dynamic code exists, dynamicDecision=absent. For keep/blocked, replacement fields must be null. All replacement strings must be complete content/code, not diffs or placeholders.
This is an explanation-only review, not conversion. Ignore the skill's year/name randomization guidance; preserve all existing question behavior. Do not edit any files, run tests/builds or spawn agents. Return only the required structured JSON.\n\nLATEST SKILL:\n${skill}`;
const followupInstruction = process.env.REVIEW_FOLLOWUP ? `
This is a second review of flagged or runtime-rejected explanations. The previous review is evidence to check, not an instruction to repeat. Distinguish a WRONG STORED ANSWER from an old EXPLANATION that names the wrong option or has incorrect reasoning: the latter is exactly what you should fix. If the prompt, choices and source image establish the stored answer, fix contradictory explanations. An elementary visual explanation need not formalize hidden coordinates or prove every distractor when ordinary inspection is sufficient. Still never invent image facts or justify a genuinely wrong/ambiguous answer. Check source assets before repeating an image-related concern. A runtime-rejected decimal candidate should use exact whole groups or quotient/remainder arithmetic. Stages in alreadyChanged must return keep; review only the remaining stage(s). Explain any remaining blocker precisely.` : '';
type Batch = { key: string; quiz: unknown; topic: unknown; questions: any[]; imagePaths: string[]; previousReviews?: unknown };
const batches: Batch[] = [];
for (const node of index.quizzes.values()) {
  const topic = index.topics.get(node.parentTopicId ?? '');
  const directory = path.join(node.directory, 'questions');
  const files = (await fs.readdir(directory).catch(() => [])).filter(name => /^q\d+\.json$/.test(name)).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  const questions = [];
  for (const file of files) {
    const filePath = path.join(directory, file);
    const bytes = await fs.readFile(filePath, 'utf8');
    const q = JSON.parse(bytes);
    if (q.type !== 'competition-question') continue;
    questions.push({ id: q.id, filePath, hash: createHash('sha256').update(bytes).digest('hex'), record: q });
  }
  for (let start = 0; start < questions.length; start += 12) {
    const selected = questions.slice(start, start + 12);
    const imagePaths = new Set<string>();
    for (const { record } of selected) {
      const references = JSON.stringify([record.assets, record.answer]).match(/asset:[^"\s\\?]+/g) ?? [];
      for (const reference of references) {
        const candidate = path.join(node.directory, 'assets', reference.slice(6));
        if (/\.(png|jpg|jpeg|webp)$/i.test(candidate) && await fs.access(candidate).then(() => true, () => false)) imagePaths.add(candidate);
      }
    }
    batches.push({ key: `${node.parentTopicId}-${node.id}-${start}`, quiz: { ...node.fields, directory: node.directory }, topic: topic?.fields,
      questions: selected, imagePaths: [...imagePaths] });
  }
}
const existingInventory = await fs.readFile(path.join(output, 'inventory.json'), 'utf8').then(JSON.parse).catch(() => null);
if (existingInventory) batches.splice(0, batches.length, ...existingInventory);
else await fs.writeFile(path.join(output, 'inventory.json'), JSON.stringify(batches, null, 2));
console.log(JSON.stringify({ event: 'inventory', questions: batches.reduce((sum, batch) => sum + batch.questions.length, 0), batches: batches.length }));
let cursor = Number(process.env.REVIEW_START ?? 0), completed = 0;
async function worker() {
  const provider = new CodexCliAiProvider(workspace);
  for (;;) {
    if (cursor >= Number(process.env.REVIEW_END ?? batches.length)) return;
    const batch = batches[cursor++];
    if (!batch) return;
    const filename = path.join(output, 'reviews', `${batch.key}.json`);
    if (await fs.access(filename).then(() => true, () => false)) { completed++; continue; }
    console.log(JSON.stringify({ event: 'start', batch: batch.key, completed, total: batches.length }));
    try {
      const response = await provider.generate({
        promptCacheKey: 'getgo-explanation-review-v1', systemPrompt: instruction + followupInstruction, outputSchema: schema,
        payload: { context: { imagePaths: batch.imagePaths }, quiz: batch.quiz, topic: batch.topic,
          previousReviews: batch.previousReviews,
          questions: batch.questions.map(({ id, filePath, record, alreadyChanged }) => ({ id, filePath, alreadyChanged,
            text: record.text, assets: record.assets, answer: record.answer, explanation: record.explanation,
            dynamic: record.dynamic, reference: record.reference })) },
      } as any);
      const result = response.output as { reviews: Array<{ id: string }> };
      if (result.reviews.length !== batch.questions.length || new Set(result.reviews.map(item => item.id)).size !== batch.questions.length
        || result.reviews.some(item => !batch.questions.some(q => q.id === item.id))) throw new Error('Incomplete review coverage');
      await fs.writeFile(filename, JSON.stringify({ batch: batch.key, finishedAt: new Date().toISOString(), ...response }, null, 2));
      completed++;
      console.log(JSON.stringify({ event: 'reviewed', batch: batch.key, completed, total: batches.length }));
    } catch (cause) {
      await fs.writeFile(filename.replace('.json', '.error.txt'), String(cause));
      console.log(JSON.stringify({ event: 'error', batch: batch.key, error: String(cause) }));
    }
  }
}
await Promise.all(Array.from({ length: Number(process.env.REVIEW_WORKERS ?? 3) }, worker));
console.log(JSON.stringify({ event: 'complete', completed, total: batches.length }));
