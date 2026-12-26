import type { ContentV2QuizSummary, ContentV2TopicSummary, QuizSummary, RepositoryViewData } from "../../../shared/domain/models.js";
import { localizedText } from "../../../shared/domain/localized-text.js";
import { v3TopicRelativePath } from "./content-v3-folders.js";
import { orderByRecent, quizActivityKey, type TopicRecentActivity } from "./recent-activity.js";

export type V3FolderRow = {
  path: string;
  title: string;
  description: string;
  kind: "folder" | "topic" | "quiz";
  topic?: ContentV2TopicSummary;
  quiz?: QuizSummary;
  contentQuiz?: ContentV2QuizSummary;
  /** Totals across every topic nested under a folder row. */
  folderTotals?: V3FolderTotals;
};

export type V3FolderTotals = {
  quizCount: number;
  /** Unknown (undefined) until every nested topic's quizzes have been loaded. */
  questionCount?: number;
  staticReviewedQuestionCount?: number;
  dynamicReviewedQuestionCount?: number;
};

const addCount = (total: number | undefined, value: number | undefined) =>
  total === undefined || value === undefined ? undefined : total + value;

const parentPath = (value: string) => value.split("/").slice(0, -1).join("/");

/** `locale`: the language of names and descriptions that have both. */
export function v3FolderRows(snapshot: RepositoryViewData, currentPath: string, locale: "en" | "vi" = "en"): V3FolderRow[] {
  const rows = new Map<string, V3FolderRow>();
  const folders = new Map<string, V3FolderTotals>();
  const topics = snapshot.contentV2.topics.map(topic => ({ topic, path: v3TopicRelativePath(topic.filePath) }));
  for (const { topic, path } of topics) {
    if (parentPath(path) === currentPath) rows.set(path, {
      path, topic, kind: "topic", title: localizedText(topic.localizedTitle ?? topic.title, locale), description: localizedText(topic.localizedDescription ?? topic.description, locale) || topic.id,
    });
    if (!path.startsWith(currentPath ? `${currentPath}/` : "")) continue;
    const remainder = path.slice(currentPath ? currentPath.length + 1 : 0);
    if (!remainder.includes("/")) continue;
    const child = remainder.split("/")[0];
    const childPath = currentPath ? `${currentPath}/${child}` : child;
    const totals = folders.get(childPath) ?? { quizCount: 0, questionCount: 0, staticReviewedQuestionCount: 0, dynamicReviewedQuestionCount: 0 };
    folders.set(childPath, totals);
    totals.quizCount += topic.quizCount ?? 0;
    totals.questionCount = addCount(totals.questionCount, topic.questionCount);
    totals.staticReviewedQuestionCount = addCount(totals.staticReviewedQuestionCount, topic.staticReviewedQuestionCount);
    totals.dynamicReviewedQuestionCount = addCount(totals.dynamicReviewedQuestionCount, topic.dynamicReviewedQuestionCount);
  }
  for (const [childPath, folderTotals] of folders) {
    const own = rows.get(childPath)?.topic;
    // A folder with its own information (SEAMO/SEAMO X, shown as "International Round") holds topics, not quizzes:
    // it is a folder named by that information. One that also holds quizzes stays a topic.
    if (own && own.quizCount > 0) continue;
    rows.set(childPath, {
      path: childPath, kind: "folder", title: (own && localizedText(own.localizedTitle ?? own.title, locale)) ?? childPath.split("/").pop() ?? childPath,
      description: own ? localizedText(own.localizedDescription ?? own.description, locale) || childPath : childPath, folderTotals,
    });
  }
  const currentTopic = topics.find(item => item.path === currentPath)?.topic;
  if (currentTopic) for (const contentQuiz of snapshot.contentV2.quizzes.filter(item => item.topicId === currentTopic.id)) {
    const quiz = snapshot.quizzes.find(item => item.contest === currentTopic.id && item.id === contentQuiz.id);
    rows.set(`${currentPath}/${contentQuiz.id}`, {
      path: `${currentPath}/${contentQuiz.id}`, quiz, contentQuiz, kind: "quiz",
      title: contentQuiz.title, description: contentQuiz.description || contentQuiz.id,
    });
  }
  return [...rows.values()].sort((left, right) => left.title.localeCompare(right.title));
}

/** Last time a row was opened or edited: topics and quizzes by their own entry, folders by their most recent nested topic. */
export function v3FolderRowActivity(row: V3FolderRow, snapshot: RepositoryViewData, activity: TopicRecentActivity): number {
  if (row.kind === "topic") return row.topic ? activity.topics[row.topic.id] ?? 0 : 0;
  if (row.kind === "quiz") {
    const topicId = row.contentQuiz?.topicId ?? row.quiz?.contest;
    const quizId = row.contentQuiz?.id ?? row.quiz?.id;
    return topicId && quizId ? activity.quizzes[quizActivityKey(topicId, quizId)] ?? 0 : 0;
  }
  const prefix = `${row.path}/`;
  let latest = 0;
  for (const topic of snapshot.contentV2.topics)
    if (v3TopicRelativePath(topic.filePath).startsWith(prefix))
      latest = Math.max(latest, activity.topics[topic.id] ?? 0);
  return latest;
}

/** Most recently opened or edited rows first; rows never touched keep their alphabetical order. */
export function orderV3FolderRowsByRecent(rows: readonly V3FolderRow[], snapshot: RepositoryViewData, activity: TopicRecentActivity): V3FolderRow[] {
  const timestamps = Object.fromEntries(rows.map(row => [`${row.kind}:${row.path}`, v3FolderRowActivity(row, snapshot, activity)]));
  return orderByRecent(rows, timestamps, row => `${row.kind}:${row.path}`);
}

export type V3QuizReviewSummary = {
  questionCount: number;
  staticReviewedQuestionCount: number;
  dynamicReviewedQuestionCount: number;
  quizCount: number;
  /** Quizzes whose every question is reviewed for both static and dynamic. */
  reviewedQuizCount: number;
};

/** Review status of a topic's own quizzes (its direct children, not nested topics). */
export function v3QuizReviewSummary(quizzes: readonly ContentV2QuizSummary[]): V3QuizReviewSummary {
  const summary: V3QuizReviewSummary = { questionCount: 0, staticReviewedQuestionCount: 0, dynamicReviewedQuestionCount: 0, quizCount: 0, reviewedQuizCount: 0 };
  for (const quiz of quizzes) {
    const staticReviewed = quiz.staticReviewedQuestionCount ?? quiz.reviewedQuestionCount;
    const dynamicReviewed = quiz.dynamicReviewedQuestionCount ?? quiz.reviewedQuestionCount;
    summary.quizCount += 1;
    summary.questionCount += quiz.questionCount;
    summary.staticReviewedQuestionCount += staticReviewed;
    summary.dynamicReviewedQuestionCount += dynamicReviewed;
    if (quiz.questionCount > 0 && staticReviewed === quiz.questionCount && dynamicReviewed === quiz.questionCount)
      summary.reviewedQuizCount += 1;
  }
  return summary;
}

/** [3, 4] → "3–4"; [1, 2, 5] → "1–2, 5"; [] → "". */
export function gradesLabel(grades: readonly number[]): string {
  const sorted = [...new Set(grades)].filter(Number.isFinite).sort((a, b) => a - b);
  const runs: string[] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end += 1;
    runs.push(start === end ? String(sorted[start]) : `${sorted[start]}–${sorted[end]}`);
    start = end + 1;
  }
  return runs.join(", ");
}

/**
 * The grades a row is for: a topic's own grades (SEAMO Paper B: 3–4), a quiz's topic's, and for a folder every
 * grade of the topics in it.
 */
export function v3RowGrades(row: V3FolderRow, topics: readonly ContentV2TopicSummary[]): number[] {
  if (row.topic) return row.topic.grades ?? [];
  const topicId = row.contentQuiz?.topicId ?? row.quiz?.contest;
  if (row.kind === "quiz") return topics.find(topic => topic.id === topicId)?.grades ?? [];
  const prefix = `${row.path}/`;
  return topics.filter(topic => v3TopicRelativePath(topic.filePath).startsWith(prefix)).flatMap(topic => topic.grades ?? []);
}
