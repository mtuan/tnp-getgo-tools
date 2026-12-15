/**
 * Scans every quiz in a V3 content folder and sets its text icon from its title and ID:
 * the year, plus a country flag and region when the title names one. Existing text icons
 * keep their theme; quizzes without an icon take the theme most quizzes in the same topic
 * folder use. Image, emoji and symbol icons are left alone.
 *
 * Dry run by default; pass --write to save. A report of every change is written either way.
 *
 *   npm run update:v3-quiz-icons -- [--write] [--topic TOPIC_ID] [--root PATH] [--report FILE]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { discoverContentV3Folders, writeContentV3Node, type ContentV3FolderNode } from '../src/features/topics/repository/content-v3-folder-discovery.js';
import { detectQuizIconParts, dominantTheme, planQuizIcon } from '../src/features/topics/domain/quiz-icon-detection.js';
import { parseTextContentIcon } from '../src/shared/domain/content-icon.js';

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
};
if (args.includes('--help')) {
  console.log('npm run update:v3-quiz-icons -- [--write] [--topic TOPIC_ID] [--root PATH] [--report FILE]');
  process.exit(0);
}
const write = args.includes('--write');
const topicFilter = option('--topic');
const root = path.resolve(option('--root') ?? '../tnp-getgo-quizzes/content-v3');
const reportPath = path.resolve(option('--report') ?? 'tmp/v3-quiz-icon-report.md');

const index = await discoverContentV3Folders(root);
const quizzesByTopic = new Map<string, ContentV3FolderNode[]>();
for (const quiz of index.quizzes.values()) {
  const topicId = quiz.parentTopicId ?? '';
  if (topicFilter && topicId !== topicFilter) continue;
  quizzesByTopic.set(topicId, [...(quizzesByTopic.get(topicId) ?? []), quiz]);
}

const describe = (icon: unknown) => {
  const text = parseTextContentIcon(icon);
  if (text) return [text.text, text.flag, text.region].filter(Boolean).join(' · ') + ` (${text.theme})`;
  return icon ? String(typeof icon === 'string' ? icon : JSON.stringify(icon)).slice(0, 40) : '—';
};
const title = (fields: Record<string, unknown>) => {
  const value = fields.title;
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return String((value as { en?: unknown }).en ?? '');
  return '';
};

const report: string[] = [`# V3 quiz icon ${write ? 'update' : 'dry run'}`, '', `Root: ${root}`, ''];
let changed = 0, unchanged = 0, skipped = 0;
for (const [topicId, quizzes] of [...quizzesByTopic].sort(([left], [right]) => left.localeCompare(right))) {
  const topic = index.topics.get(topicId);
  const folderTheme = dominantTheme(quizzes.map(quiz => quiz.fields.icon)) ?? parseTextContentIcon(topic?.fields.icon)?.theme;
  const rows: string[] = [];
  for (const quiz of quizzes.sort((left, right) => left.id.localeCompare(right.id))) {
    const quizTitle = title(quiz.fields);
    const plan = planQuizIcon(quiz.fields.icon, detectQuizIconParts(quizTitle, quiz.id), folderTheme);
    if (plan.action === 'skip') {
      skipped++;
      rows.push(`| ${quiz.id} | ${quizTitle} | ${describe(quiz.fields.icon)} | skipped: ${plan.reason} |`);
      continue;
    }
    if (!plan.changed) { unchanged++; continue; }
    changed++;
    rows.push(`| ${quiz.id} | ${quizTitle} | ${describe(quiz.fields.icon)} | ${describe(plan.icon)} |`);
    if (write) await writeContentV3Node(quiz, { ...quiz.fields, icon: plan.icon });
  }
  if (!rows.length) continue;
  report.push(`## ${topicId} (folder theme: ${folderTheme ?? 'none'})`, '', '| Quiz | Title | Before | After |', '|---|---|---|---|', ...rows, '');
}
report.splice(4, 0, `${write ? 'Updated' : 'Would update'} ${changed} quizzes; ${unchanged} already correct; ${skipped} skipped.`, '');
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, `${report.join('\n')}\n`);
console.log(`${write ? 'Updated' : 'Would update'} ${changed} quizzes; ${unchanged} already correct; ${skipped} skipped.`);
console.log(`Report: ${reportPath}`);
if (!write && changed) console.log('Run again with --write to save these changes.');
