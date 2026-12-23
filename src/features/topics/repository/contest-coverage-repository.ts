import { promises as fs } from "node:fs";
import path from "node:path";
import { groupedQuizQuestionsRoute } from "./content-source.js";
import { normalizeRound, readRound, roundOfFolder, sortRounds, standardRoundTitles } from "../domain/contest-rounds.js";
import { buildContestCoverage, contestCoverageConfigSchema, type ContestCoverage, type ContestCoverageConfig, type CoverageLevel, type CoverageQuiz } from "../domain/contest-coverage.js";
import { contentV3FolderManifestSchema, folderManifest } from "../domain/content-v3-folder-manifest.js";
import { contentV2TopicSchema } from "../domain/content-v2.js";
import { contestNames, contestsNamed, matchSourceCandidates, sourcePaperSlots, type SourceCandidateFile } from "../domain/contest-source-candidates.js";
import { readSourceCandidateFiles } from "./contest-source-candidates-repository.js";
import { readSourceFileVocabulary } from "../../source-sites/main/source-file-facts-repository.js";
import { readContestDuplicates } from "./contest-duplicates-repository.js";
import { isContextQuestion } from "../domain/shared-context.js";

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

/** A manifest title as { en, vi }: "International Round" or { en: "International Round", vi: "Vòng Quốc tế" }. */
function localized(value: unknown): { en?: string; vi?: string } | undefined {
  if (typeof value === "string") return value.trim() ? { en: value, vi: value } : undefined;
  if (!value || typeof value !== "object") return undefined;
  const { en, vi } = value as Record<string, unknown>;
  const title = { ...(typeof en === "string" && en.trim() ? { en } : {}), ...(typeof vi === "string" && vi.trim() ? { vi } : {}) };
  return Object.keys(title).length ? title : undefined;
}

async function subdirectories(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && !ignored.has(entry.name)).map(entry => entry.name).sort();
}

/**
 * A quiz's questions, not counting shared contexts (passages and figures several questions use); and how many of
 * its records are reviewed in both Static and Dynamic, of how many, as the quiz list's review column counts them.
 */
async function questionCount(quizDirectory: string): Promise<{ count: number; review: { reviewed: number; total: number } }> {
  const directory = path.join(quizDirectory, "questions");
  const files = (await fs.readdir(directory).catch(() => [] as string[])).filter(name => name.endsWith(".json"));
  const records = (await Promise.all(files.map(name => readJson(path.join(directory, name))))).filter((record): record is Record<string, unknown> => Boolean(record) && record!.type === "competition-question");
  const stages = (record: Record<string, unknown>) => (record.reviewStages && typeof record.reviewStages === "object" ? record.reviewStages : {}) as { static?: boolean; dynamic?: boolean };
  const done = (record: Record<string, unknown>) => record.status === "reviewed";
  // Questions the sync leaves out are not counted, reviewed or not.
  const counted = records.filter(record => record.syncIgnored !== true);
  const reviewedStatic = counted.filter(record => stages(record).static ?? done(record)).length;
  // A shared context passage has no dynamic version, so it counts as reviewed for Dynamic.
  const reviewedDynamic = counted.filter(record => isContextQuestion(record) || (stages(record).dynamic ?? done(record))).length;
  return { count: records.filter(record => !isContextQuestion(record)).length, review: { reviewed: Math.min(reviewedStatic, reviewedDynamic), total: counted.length } };
}

/**
 * The hash of the PDF a quiz was converted from, as its extract records it (near the file's top, so only that is
 * read: some extracts are several MB). Matches the quiz to its source paper by file, not by guessing from the region.
 */
async function extractSourceSha256(quizDirectory: string): Promise<string | undefined> {
  const handle = await fs.open(path.join(quizDirectory, "source-extract", "document.json"), "r").catch(() => null);
  if (!handle) return undefined;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(4096), 0, 4096, 0);
    return /"source"\s*:\s*\{[^{}]*?"sha256"\s*:\s*"([0-9a-f]{64})"/.exec(buffer.subarray(0, bytesRead).toString("utf8"))?.[1];
  } finally { await handle.close(); }
}

async function readQuiz(repository: string, topicId: string, topicDirectory: string, quizId: string): Promise<CoverageQuiz | undefined> {
  const quizDirectory = path.join(topicDirectory, "quizzes", quizId);
  const [document, questions, extractSha, sourcePdf] = await Promise.all([folderDocument(quizDirectory, "quiz.json"), questionCount(quizDirectory),
    extractSourceSha256(quizDirectory), fs.access(path.join(quizDirectory, "source.pdf")).then(() => true, () => false)]);
  if (!document) return undefined;
  const { fields } = document;
  const icon = fields.icon && typeof fields.icon === "object" ? fields.icon as Record<string, unknown> : undefined;
  const region = typeof fields.region === "string" ? fields.region : typeof icon?.region === "string" ? icon.region : undefined;
  const id = typeof fields.id === "string" ? fields.id : quizId;
  return {
    topicId, quizId: id, manifestPath: document.file, questionCount: questions.count, review: questions.review, ...(sourcePdf ? { hasSourcePdf: true } : {}), route: groupedQuizQuestionsRoute(repository, topicDirectory, quizId), title: text(fields.title) || id,
    ...(fields.year !== undefined ? { storedYear: String(fields.year) } : {}),
    ...(region ? { storedRegion: region } : {}),
    ...(typeof fields.status === "string" ? { status: fields.status } : {}),
    ...(typeof fields.sourceSha256 === "string" ? { sourceSha256: fields.sourceSha256 } : extractSha ? { sourceSha256: extractSha } : {}),
  };
}

interface LevelTopic { topicId: string; title: string; order: number; directory: string; quizNames: string[] }

/** A subfolder's topic, or null when it is a plain folder. A topic without quizzes yet (SEAMO X Paper A) still counts. */
async function readTopic(directory: string): Promise<LevelTopic | null> {
  const quizNames = await subdirectories(path.join(directory, "quizzes"));
  const fields = await folderFields(directory, "topic.json");
  if (!fields || (!quizNames.length && await hasTopics(directory))) return null;
  return {
    topicId: typeof fields.id === "string" ? fields.id : path.basename(directory), title: text(fields.title) || path.basename(directory),
    order: typeof fields.order === "number" ? fields.order : Number.MAX_SAFE_INTEGER, directory, quizNames,
  };
}

async function hasTopics(directory: string): Promise<boolean> {
  for (const name of await subdirectories(directory)) if (await folderFields(path.join(directory, name), "topic.json")) return true;
  return false;
}

/**
 * The round a round folder holds: "" (the main round) for "National Round", "Main Round" or "Round 1", else the
 * round it names ("Final") or its own name ("SEAMO X").
 */
export { roundOfFolder };

/** "SEAMO · International Round · PAPER A" → "paper a": the level a topic is, whatever its round. */
const levelName = (title: string) => (title.split(/\s+[·|-]\s+/).pop() ?? title).toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The folder's levels with their quizzes. Topics directly in the folder are its levels. A plain subfolder holding
 * topics is a round ("SEAMO/National Round", "SEAMO/SEAMO X"): its topics join the level of the same name
 * (Paper A), and their quizzes count for that round.
 */
async function readLevels(repository: string, directory: string, contest: string): Promise<{ levels: CoverageLevel[]; quizzes: CoverageQuiz[]; roundTitles: NonNullable<ContestCoverage["roundTitles"]> }> {
  const entries: Array<{ topic: LevelTopic; round?: string }> = [];
  const roundTitles: NonNullable<ContestCoverage["roundTitles"]> = {};
  await Promise.all((await subdirectories(directory)).map(async name => {
    const topic = await readTopic(path.join(directory, name));
    if (topic) { entries.push({ topic }); return; }
    const round = normalizeRound(contest, roundOfFolder(name));
    const title = localized((await folderFields(path.join(directory, name), "topic.json"))?.title);
    if (round && title) roundTitles[round] = title;
    for (const child of await subdirectories(path.join(directory, name))) {
      const nested = await readTopic(path.join(directory, name, child));
      if (nested) entries.push({ topic: nested, round });
    }
  }));
  // The main round's topic names the level; a topic of another round joins it by name.
  entries.sort((a, b) => Number(Boolean(a.round)) - Number(Boolean(b.round)) || a.topic.order - b.topic.order);
  const byName = new Map<string, CoverageLevel>();
  const levels: CoverageLevel[] = [];
  const quizzes: CoverageQuiz[] = [];
  for (const { topic, round } of entries) {
    const key = round === undefined ? topic.topicId : levelName(topic.title);
    let level = round === undefined ? undefined : byName.get(key);
    if (!level) {
      level = { topicId: topic.topicId, title: round === undefined ? topic.title : topic.title.split(/\s+[·|-]\s+/).pop() ?? topic.title, order: topic.order };
      levels.push(level);
      byName.set(round === undefined ? levelName(topic.title) : key, level);
    }
    if (round !== undefined && !level.rounds?.includes(round)) level.rounds = [...level.rounds ?? [], round];
    const loaded = await Promise.all(topic.quizNames.map(quiz => readQuiz(repository, topic.topicId, topic.directory, quiz)));
    // A main-round folder leaves a quiz's round to its title ("Grade 6 Pre NE" in ITMC/Round 1 is Pre-NE).
    for (const quiz of loaded) if (quiz) quizzes.push({ ...quiz, topicId: level.topicId,
      storedRound: round || normalizeRound(contest, readRound(contest, `${quiz.title} ${quiz.quizId}`) ?? "") });
  }
  levels.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, undefined, { numeric: true }));
  return { levels, quizzes, roundTitles };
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

/** `sourceFiles`: the source catalog when the caller already read it (every contest at once reads it once). */
export async function loadContestCoverage(repository: string, relativePath: string, sourceFiles?: SourceCandidateFile[] | null): Promise<ContestCoverage> {
  const directory = contestDirectory(repository, relativePath);
  // The top folder's name is the contest the source files name ("ITMC", also for "SEAMO/National Round");
  // papers there mark slots that were held.
  const contest = contestOfFolder(relativePath);
  const [{ levels, quizzes, roundTitles: folderTitles }, config, files] = await Promise.all([readLevels(repository, directory, contest), readCoverageConfig(directory),
    sourceFiles !== undefined ? sourceFiles : readSourceCandidateFiles(repository).catch(() => null)]);
  // A round folder's own name for its round wins over the contest's standard one.
  const roundTitles = { ...standardRoundTitles(contest), ...folderTitles };
  const titled = Object.keys(roundTitles).length ? { roundTitles } : {};
  const ordered = (built: ContestCoverage): ContestCoverage => ({ ...built, rounds: config?.rounds ? built.rounds : sortRounds(contest, built.rounds) });
  if (!files) return { ...ordered(buildContestCoverage(levels, quizzes, config)), ...titled };
  const coverage = ordered(buildContestCoverage(levels, quizzes, config, sourcePaperSlots(contest, levels, files)));
  return { ...coverage, sources: matchSourceCandidates(contest, coverage, files), ...titled };
}

/**
 * Saves the coverage settings in the folder's manifest, keeping its other fields and settings. A folder without a
 * manifest (IKMC, SEAMO) gets one, as saving its folder information does; a legacy topic.json is kept as is.
 */
/** The top content-v3 folders that are contests (IKMC, SEAMO, ITMC, …), not their backups or other collections. */
export async function contestFolderNames(repository: string): Promise<string[]> {
  return (await subdirectories(path.join(repository, "content-v3")))
    .filter(name => !/\(backup\)\s*$/i.test(name) && contestNames.includes(name.toUpperCase()));
}

/**
 * Every contest's coverage, read with the source catalog once: the contest folders, and the contests the source files
 * name or that were added by hand, which have no folder yet (`started: false`, with only their source files).
 */
export async function loadAllContestCoverage(repository: string): Promise<Array<{ folder: string; coverage: ContestCoverage; started: boolean }>> {
  const [folders, files, vocabulary, duplicates] = await Promise.all([subdirectories(path.join(repository, "content-v3")),
    readSourceCandidateFiles(repository).catch(() => null), readSourceFileVocabulary(repository), readContestDuplicates(repository)]);
  const named = contestsNamed(files ?? [], vocabulary.contests);
  const started = folders.filter(name => !/\(backup\)\s*$/i.test(name) && (contestNames.includes(name.toUpperCase()) || named.has(name.toUpperCase())));
  const startedNames = new Set(started.map(name => name.toUpperCase()));
  const waiting = [...named.keys()].filter(name => !startedNames.has(name)).sort();
  return Promise.all([...started.map(folder => ({ folder, started: true })), ...waiting.map(folder => ({ folder, started: false }))]
    .map(async ({ folder, started: has }) => {
      const marks = duplicates[folder.toUpperCase()];
      return { folder, started: has, coverage: { ...await loadContestCoverage(repository, folder, files), ...marks } };
    }));
}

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
