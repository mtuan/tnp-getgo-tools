import type { IpcMain } from "electron";
import { parseDeployScope } from "../../content-v3-deploy/main/v3-deploy-ipc.js";
import type { V2FormatTarget } from "../domain/v2-format-deploy.js";
import type { V2FormatDeployService } from "./v2-format-deploy-service.js";

function target(value: unknown): V2FormatTarget {
  if (value !== "development" && value !== "staging" && value !== "production") throw new Error("Choose Dev, Staging or Prod.");
  return value;
}

export function registerV2FormatDeployIpc(ipcMain: IpcMain, service: V2FormatDeployService) {
  ipcMain.handle("content-v2-format:state", (_event, value: unknown) => service.state(target(value)));
  ipcMain.handle("content-v2-format:deploy", (_event, value: unknown, scope: unknown) => service.deploy(target(value), parseDeployScope(scope)));
}
