import os from "node:os";
import path from "node:path";
import { net, type IpcMain } from "electron";
import type { AiCliProviderPreference } from "../../../shared/domain/ai-cli-provider.js";
import { runCliJsonTask } from "../../ai/main/cli-json-task.js";
import { contestScheduleHosts } from "../domain/contest-schedule-data.js";
import type { ContestScheduleSnapshot } from "../domain/contest-schedule-updates.js";
import { ContestScheduleRepository } from "../repository/contest-schedule-repository.js";
import { ContestScheduleJobManager } from "./contest-schedule-jobs.js";

const pageTimeoutMs = 20_000;
const maxPageBytes = 4 * 1024 * 1024;
const firstCheckDelayMs = 60_000;
const dueCheckIntervalMs = 30 * 60_000;

/** A watched page's HTML. Redirects may not leave the watched sites. */
async function readPage(url: string): Promise<string> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(pageTimeoutMs), credentials: "omit", headers: { accept: "text/html" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (response.url && !contestScheduleHosts.has(new URL(response.url).hostname)) throw new Error("Redirected to another site.");
  if (!/html/i.test(response.headers.get("content-type") ?? "")) throw new Error("Not a web page.");
  const html = await response.text();
  if (html.length > maxPageBytes) throw new Error("The page is too large.");
  return html;
}

/**
 * The contest schedule and its daily check. While Tools is open it looks every half hour whether today's check is
 * still to do, so a day missed while it was closed is caught up a minute after it starts.
 */
export function registerContestScheduleIpc(ipcMain: IpcMain, { userDataPath, preference }: { userDataPath: string; preference(): Promise<AiCliProviderPreference> }): ContestScheduleJobManager {
  const repository = new ContestScheduleRepository(path.join(userDataPath, "contest-schedule.json"));
  const jobs = new ContestScheduleJobManager(userDataPath, repository, {
    readPage, isOnline: () => net.isOnline(),
    // Run outside the repositories: the pages are strangers' text, and the answer needs no file.
    ask: (prompt, schema) => {
      const task = runCliJsonTask({ cwd: os.tmpdir(), prompt, schema, preference });
      return { result: task.result.then(({ output }) => output), cancel: task.cancel };
    },
  });
  ipcMain.handle("contest-schedule:read", async (): Promise<ContestScheduleSnapshot> => {
    const running = (await jobs.list()).find(job => job.status === "queued" || job.status === "running");
    return { ...await repository.read(), ...(running ? { runningJobId: running.id } : {}) };
  });
  ipcMain.handle("contest-schedule:check", async () => (await jobs.start()).id);
  const checkIfDue = () => void jobs.startIfDue().catch(cause => console.error("Could not start the daily contest date check", cause));
  setTimeout(checkIfDue, firstCheckDelayMs).unref();
  setInterval(checkIfDue, dueCheckIntervalMs).unref();
  return jobs;
}
