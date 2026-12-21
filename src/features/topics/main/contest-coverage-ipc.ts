import path from "node:path";
import type { IpcMain } from "electron";
import { loadContestCoverage } from "../repository/contest-coverage-repository.js";

interface Dependencies { repositoryRoot(): Promise<string> }

/** The Coverage tab of a content-v3 contest folder: which levels, years and regions have quizzes. */
export function registerContestCoverageIpc(ipcMain: IpcMain, { repositoryRoot }: Dependencies): void {
  ipcMain.handle("content-v3:coverage", async (_event, relativePathValue: unknown) => {
    if (typeof relativePathValue !== "string") throw new Error("Invalid folder path.");
    const segments = relativePathValue.split("/").filter(Boolean);
    if (!segments.length || !segments.every(segment => /^[A-Za-z0-9_() -]+$/.test(segment) && segment !== ".." && segment !== "."))
      throw new Error("Invalid folder path.");
    return loadContestCoverage(await repositoryRoot(), segments.join(path.sep));
  });
}
