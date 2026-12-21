import { promises as fs } from "node:fs";
import path from "node:path";
import { groupedQuizQuestionsRoute } from "./content-source.js";
import { buildContestCoverage, contestCoverageConfigSchema, type ContestCoverage, type ContestCoverageConfig, type CoverageLevel, type CoverageQuiz } from "../domain/contest-coverage.js";
import { contentV3FolderManifestSchema, folderManifest } from "../domain/content-v3-folder-manifest.js";
import { contentV2TopicSchema } from "../domain/content-v2.js";
import { matchSourceCandidates, sourcePaperSlots } from "../domain/contest-source-candidates.js";
import { readSourceCandidateFiles } from "./contest-source-candidates-repository.js";

/**
 * Reads a contest folder's topics (its levels) and their quizzes, and its coverage settings, kept with the folder's
 * other settings in its manifest as `configuration.coverage`.
 */

const ignored = new Set(["assets", "icons", "node_modules", "questions", "quizzes", "resources", "source-extract", "source-bundles"]);

async function readJson(file: string): Promise<Record<string, unknown> | undefined> {
  try { return JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>; } catch { return undefined; }
}

/** A topic's or quiz's own fields: manifest.json keeps them under `fields`; older folders have topic.json or quiz.json. */
async function folderFields(directory: string, legacyFile: string): Promise<Record<string, unknown> | undefined> {
  return (await folderDocument(directory, legacyFile))?.fields;
}

/** The fields and the file they were read from. */
async function folderDocument(directory: string, legacyFile: string): Promise<{ fields: Record<string, unknown>; file: string } | undefined> {
  const manifestFile = path.join(directory, "manifest.json");
  const manifest = await readJson(manifestFile);
  if (manifest) return { fields: (manifest.fields as Record<string, unknown> | undefined) ?? manifest, file: manifestFile };
  const legacy = await readJson(path.join(directory, legacyFile));
  return legacy && { fields: legacy, file: path.join(directory, legacyFile) };
}

const text = (value: unknown): string => typeof value === "string" ? value
  : value && typeof value === "object" ? text((value as Record<string, unknown>).en ?? (value as Record<string, unknown>).vi) : "";

async function subdirectories(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && !ignored.has(entry.name)).map(entry => entry.name).sort();
}

async function readQuiz(repository: string, topicId: string, topicDirectory: string, quizId: string): Promise<CoverageQuiz | undefined> {
  const document = await folderDocument(path.join(topicDirectory, "quizzes", quizId), "quiz.json");
  if (!document) return undefined;
  const { fields } = document;
  const icon = fields.icon && typeof fields.icon === "object" ? fields.icon as Record<string, unknown> : undefined;
  const region = typeof fields.region === "string" ? fields.region : typeof icon?.region === "string" ? icon.region : undefined;
  const id = typeof fields.id === "string" ? fields.id : quizId;
  return {
    topicId, quizId: id, manifestPath: document.file, route: groupedQuizQuestionsRoute(repository, topicDirectory, quizId), title: text(fields.title) || id,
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

/** The contest of a content-v3 folder: its first segment ("SEAMO" for "SEAMO/SEAMO X"). */
export const contestOfFolder = (relativePath: string) => relativePath.split(/[\\/]/).filter(Boolean)[0] ?? "";

function contestDirectory(repository: string, relativePath: string) {
  const contentRoot = path.join(repository, "content-v3");
  const directory = path.resolve(contentRoot, relativePath);
  const relative = path.relative(contentRoot, directory);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The selected folder is outside content-v3.");
  return directory;
}

async function readCoverageConfig(directory: string): Promise<ContestCoverageConfig | null> {
  const manifest = await readJson(path.join(directory, "manifest.json"));
  const saved = (manifest?.configuration as Record<string, unknown> | undefined)?.coverage;
  if (saved === undefined) return null;
  const parsed = contestCoverageConfigSchema.safeParse(saved);
  return parsed.success ? parsed.data : null;
}

export async function loadContestCoverage(repository: string, relativePath: string): Promise<ContestCoverage> {
  const directory = contestDirectory(repository, relativePath);
  const [{ levels, quizzes }, config, files] = await Promise.all([readLevels(repository, directory), readCoverageConfig(directory),
    readSourceCandidateFiles(repository).catch(() => null)]);
  // The top folder's name is the contest the source files name ("ITMC", also for "SEAMO/National Round");
  // papers there mark slots that were held.
  const contest = contestOfFolder(relativePath);
  if (!files) return buildContestCoverage(levels, quizzes, config);
  const coverage = buildContestCoverage(levels, quizzes, config, sourcePaperSlots(contest, levels, files));
  return { ...coverage, sources: matchSourceCandidates(contest, coverage, files) };
}

/**
 * Saves the coverage settings in the folder's manifest, keeping its other fields and settings. A folder without a
 * manifest (IKMC, SEAMO) gets one, as saving its folder information does; a legacy topic.json is kept as is.
 */
export async function saveContestCoverageConfig(repository: string, relativePath: string, value: unknown): Promise<ContestCoverage> {
  const config = contestCoverageConfigSchema.parse(value);
  const directory = contestDirectory(repository, relativePath);
  const manifestPath = path.join(directory, "manifest.json");
  const existing = await readJson(manifestPath);
  let manifest;
  if (existing) manifest = contentV3FolderManifestSchema.parse(existing);
  else {
    if (await readJson(path.join(directory, "topic.json"))) throw new Error("This folder is a topic, not a contest folder.");
    const name = path.basename(directory);
    const id = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    manifest = folderManifest("topic", contentV2TopicSchema.parse({
      schemaVersion: 2, id: /^[a-z]/.test(id) ? id : `folder-${id || "new"}`, type: "competition", title: { en: name, vi: name },
      description: "", subjects: [], grades: [], supportedLanguages: ["en", "vi"], status: "draft", order: 0,
      subject: "mathematics", rounds: [], gradeGroups: [],
    }));
  }
  const configuration = { ...manifest.configuration, coverage: config };
  await fs.writeFile(manifestPath, `${JSON.stringify({ ...manifest, configuration }, null, 2)}\n`);
  return loadContestCoverage(repository, relativePath);
}
