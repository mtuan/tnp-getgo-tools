import path from "node:path";
import type { IpcMain } from "electron";
import { loadContestCoverage, saveContestCoverageConfig } from "../repository/contest-coverage-repository.js";
import { placeInContestArchive } from "../repository/contest-source-import.js";

interface Dependencies { repositoryRoot(): Promise<string> }

function folderPath(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid folder path.");
  const segments = value.split("/").filter(Boolean);
  if (!segments.length || !segments.every(segment => /^[A-Za-z0-9_() -]+$/.test(segment) && segment !== ".." && segment !== "."))
    throw new Error("Invalid folder path.");
  return segments.join(path.sep);
}

/** The Coverage tab of a content-v3 contest folder: which levels, years and regions have quizzes. */
export function registerContestCoverageIpc(ipcMain: IpcMain, { repositoryRoot }: Dependencies): void {
  ipcMain.handle("content-v3:coverage", async (_event, relativePathValue: unknown) =>
    loadContestCoverage(await repositoryRoot(), folderPath(relativePathValue)));
  ipcMain.handle("content-v3:coverage:save", async (_event, relativePathValue: unknown, config: unknown) =>
    saveContestCoverageConfig(await repositoryRoot(), folderPath(relativePathValue), config));
  // A source paper for a missing slot goes into the contest's own archive with that slot's level and year; the
  // renderer then converts the returned file with the archive import.
  ipcMain.handle("content-v3:coverage:place-source", async (_event, relativePathValue: unknown, sourcePath: unknown, slot: unknown) => {
    const contest = path.basename(folderPath(relativePathValue));
    const { level, year } = (slot ?? {}) as { level?: unknown; year?: unknown };
    return placeInContestArchive(await repositoryRoot(), contest, sourcePath, { level, year });
  });
}
