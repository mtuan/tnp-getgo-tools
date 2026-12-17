import type { IpcMain } from "electron";
import type { V2FormatTarget } from "../domain/v2-format-deploy.js";
import type { V2FormatDeployService } from "./v2-format-deploy-service.js";

const idPattern = /^[a-z0-9][a-z0-9_-]*$/;

function target(value: unknown): V2FormatTarget {
  if (value !== "development" && value !== "production") throw new Error("Choose Dev or Prod.");
  return value;
}

export function registerV2FormatDeployIpc(ipcMain: IpcMain, service: V2FormatDeployService) {
  ipcMain.handle("content-v2-format:state", (_event, value: unknown) => service.state(target(value)));
  ipcMain.handle("content-v2-format:deploy", (_event, value: unknown, topicIds: unknown) => {
    if (topicIds !== null && (!Array.isArray(topicIds) || !topicIds.every((id) => typeof id === "string" && idPattern.test(id))))
      throw new Error("Invalid topic list.");
    return service.deploy(target(value), topicIds as string[] | null);
  });
}
