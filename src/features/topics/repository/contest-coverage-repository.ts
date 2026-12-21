import { promises as fs } from "node:fs";
import path from "node:path";
import { groupedQuizQuestionsRoute } from "./content-source.js";
import { buildContestCoverage, type ContestCoverage, type ContestCoverageConfig, type CoverageLevel, type CoverageQuiz } from "../domain/contest-coverage.js";

/** Reads a contest folder's topics (its levels), their quizzes and its coverage.json, and builds its coverage. */

const ignored = new Set(["assets", "icons", "node_modules", "questions", "quizzes", "resources", "source-extract", "source-bundles"]);

async function readJson(file: string): Promise<Record<string, unknown> | undefined> {
  try { return JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>; } catch { return undefined; }
}

/** A topic's or quiz's own fields: manifest.json keeps them under `fields`; older folders have topic.json or quiz.json. */
async function folderFields(directory: string, legacyFile: string): Promise<Record<string, unknown> | undefined> {
  const manifest = await readJson(path.join(directory, "manifest.json"));
  if (manifest) return (manifest.fields as Record<string, unknown> | undefined) ?? manifest;
  return readJson(path.join(directory, legacyFile));
}

const text = (value: unknown): string => typeof value === "string" ? value
  : value && typeof value === "object" ? text((value as Record<string, unknown>).en ?? (value as Record<string, unknown>).vi) : "";

async function subdirectories(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && !ignored.has(entry.name)).map(entry => entry.name).sort();
}

async function readQuiz(repository: string, topicId: string, topicDirectory: string, quizId: string): Promise<CoverageQuiz | undefined> {
  const fields = await folderFields(path.join(topicDirectory, "quizzes", quizId), "quiz.json");
  if (!fields) return undefined;
  const icon = fields.icon && typeof fields.icon === "object" ? fields.icon as Record<string, unknown> : undefined;
  const region = typeof fields.region === "string" ? fields.region : typeof icon?.region === "string" ? icon.region : undefined;
  const id = typeof fields.id === "string" ? fields.id : quizId;
  return {
    topicId, quizId: id, route: groupedQuizQuestionsRoute(repository, topicDirectory, quizId), title: text(fields.title) || id,
    ...(fields.year !== undefined ? { storedYear: String(fields.year) } : {}),
    ...(region ? { storedRegion: region } : {}),
    ...(typeof fields.status === "string" ? { status: fields.status } : {}),
    ...(typeof fields.sourceSha256 === "string" ? { sourceSha256: fields.sourceSha256 } : {}),
  };
}

/** The topics directly in the folder (its levels), with their quizzes. */
async function readLevels(repository: string, directory: string): Promise<{ levels: CoverageLevel[]; quizzes: CoverageQuiz[] }> {
  const levels: CoverageLevel[] = [];
  const quizzes: CoverageQuiz[] = [];
  await Promise.all((await subdirectories(directory)).map(async name => {
    const topicDirectory = path.join(directory, name);
    const quizNames = await subdirectories(path.join(topicDirectory, "quizzes"));
    // A topic without quizzes yet (SEAMO X Paper A) is still a level; a plain subfolder is not.
    const fields = await folderFields(topicDirectory, "topic.json");
    if (!fields) return;
    const topicId = typeof fields.id === "string" ? fields.id : name;
    levels.push({ topicId, title: text(fields.title) || name, order: typeof fields.order === "number" ? fields.order : Number.MAX_SAFE_INTEGER });
    const loaded = await Promise.all(quizNames.map(quiz => readQuiz(repository, topicId, topicDirectory, quiz)));
    quizzes.push(...loaded.filter((quiz): quiz is CoverageQuiz => Boolean(quiz)));
  }));
  levels.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, undefined, { numeric: true }));
  return { levels, quizzes };
}

export async function loadContestCoverage(repository: string, relativePath: string): Promise<ContestCoverage> {
  const contentRoot = path.join(repository, "content-v3");
  const directory = path.resolve(contentRoot, relativePath);
  const relative = path.relative(contentRoot, directory);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The selected folder is outside content-v3.");
  const [{ levels, quizzes }, config] = await Promise.all([
    readLevels(repository, directory),
    readJson(path.join(directory, "coverage.json")) as Promise<ContestCoverageConfig | undefined>,
  ]);
  return buildContestCoverage(levels, quizzes, config ?? null);
}
