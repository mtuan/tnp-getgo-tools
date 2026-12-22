import path from "node:path";
import type { IpcMain } from "electron";
import { contestOfFolder, loadAllContestCoverage, loadContestCoverage, saveContestCoverageConfig } from "../repository/contest-coverage-repository.js";
import { placeInContestArchive } from "../repository/contest-source-import.js";
import { isContentV3FolderName } from "../domain/content-v3-folders.js";

interface Dependencies { repositoryRoot(): Promise<string> }

function folderPath(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid folder path.");
  const segments = value.split("/").filter(Boolean);
  if (!segments.length || !segments.every(isContentV3FolderName))
    throw new Error("Invalid folder path.");
  return segments.join(path.sep);
}

/** The Coverage tab of a content-v3 contest folder: which levels, years and regions have quizzes. */
export function registerContestCoverageIpc(ipcMain: IpcMain, { repositoryRoot }: Dependencies): void {
  ipcMain.handle("content-v3:contests", async () => loadAllContestCoverage(await repositoryRoot()));
  ipcMain.handle("content-v3:coverage", async (_event, relativePathValue: unknown) =>
    loadContestCoverage(await repositoryRoot(), folderPath(relativePathValue)));
  ipcMain.handle("content-v3:coverage:save", async (_event, relativePathValue: unknown, config: unknown) =>
    saveContestCoverageConfig(await repositoryRoot(), folderPath(relativePathValue), config));
  // A source paper for a missing slot goes into the contest's own archive with that slot's level and year; the
  // renderer then converts the returned file with the archive import.
  ipcMain.handle("content-v3:coverage:place-source", async (_event, relativePathValue: unknown, sourcePath: unknown, slot: unknown, pages: unknown) => {
    const contest = contestOfFolder(folderPath(relativePathValue));
    const { level, year } = (slot ?? {}) as { level?: unknown; year?: unknown };
    return placeInContestArchive(await repositoryRoot(), contest, sourcePath, { level, year }, pages);
  });
}
