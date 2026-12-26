import path from "node:path";
import type { IpcMain } from "electron";
import { contestOfFolder, loadAllContestCoverage, loadContestCoverage, saveContestCoverageConfig } from "../repository/contest-coverage-repository.js";
import { keepQuizCountsIn } from "../repository/contest-quiz-counts.js";
import { placeInContestArchive } from "../repository/contest-source-import.js";
import { readContestDuplicates, saveContestDistinct, saveContestDuplicate } from "../repository/contest-duplicates-repository.js";
import { saveContestQuizRegion } from "../repository/contest-quiz-region.js";
import { isContentV3FolderName } from "../domain/content-v3-folders.js";
import { readSavedQuizQuestions } from "../../quiz-editor/repository/quiz-questions-read.js";

interface Dependencies {
  repositoryRoot(): Promise<string>;
  /** Where the quizzes' question counts are kept between runs. */
  quizCountsFile: string;
}

function folderPath(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid folder path.");
  const segments = value.split("/").filter(Boolean);
  if (!segments.length || !segments.every(isContentV3FolderName))
    throw new Error("Invalid folder path.");
  return segments.join(path.sep);
}

/** The Coverage tab of a content-v3 contest folder: which levels, years and regions have quizzes. */
export function registerContestCoverageIpc(ipcMain: IpcMain, { repositoryRoot, quizCountsFile }: Dependencies): void {
  keepQuizCountsIn(quizCountsFile);
  ipcMain.handle("content-v3:contests", async () => loadAllContestCoverage(await repositoryRoot()));
  // A contest cell's quiz, previewed: its saved questions, read only. The manifest (or legacy quiz.json) must be in content-v3.
  ipcMain.handle("content-v3:quiz-questions:read", async (_event, manifestPath: unknown) => {
    const root = await repositoryRoot();
    if (typeof manifestPath !== "string" || !path.isAbsolute(manifestPath) || !["manifest.json", "quiz.json"].includes(path.basename(manifestPath)))
      throw new Error("Invalid quiz manifest path.");
    const relative = path.relative(path.join(root, "content-v3"), path.resolve(manifestPath));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("The quiz is outside content-v3.");
    return readSavedQuizQuestions(path.resolve(manifestPath));
  });
  // A contest's duplicate marks, kept with the sources: a contest with no folder yet can have them.
  ipcMain.handle("content-v3:quiz-region:save", async (_event, manifestPath: unknown, region: unknown) =>
    saveContestQuizRegion(await repositoryRoot(), manifestPath, region));
  ipcMain.handle("content-v3:contest-duplicates", async () => readContestDuplicates(await repositoryRoot()));
  ipcMain.handle("content-v3:contest-duplicate:save", async (_event, contest: unknown, item: unknown, keep: unknown) =>
    saveContestDuplicate(await repositoryRoot(), contest, item, keep));
  ipcMain.handle("content-v3:contest-distinct:save", async (_event, contest: unknown, a: unknown, b: unknown, distinct: unknown) =>
    saveContestDistinct(await repositoryRoot(), contest, a, b, distinct));
  ipcMain.handle("content-v3:coverage", async (_event, relativePathValue: unknown) =>
    loadContestCoverage(await repositoryRoot(), folderPath(relativePathValue)));
  ipcMain.handle("content-v3:coverage:save", async (_event, relativePathValue: unknown, config: unknown) =>
    saveContestCoverageConfig(await repositoryRoot(), folderPath(relativePathValue), config));
  // A source paper for a missing slot goes into the contest's own archive with that slot's level, round and year; the
  // renderer then converts the returned file with the archive import.
  ipcMain.handle("content-v3:coverage:place-source", async (_event, relativePathValue: unknown, sourcePath: unknown, slot: unknown, pages: unknown) => {
    const contest = contestOfFolder(folderPath(relativePathValue));
    const { level, year, round } = (slot ?? {}) as { level?: unknown; year?: unknown; round?: unknown };
    return placeInContestArchive(await repositoryRoot(), contest, sourcePath, { level, year, round }, pages);
  });
}
