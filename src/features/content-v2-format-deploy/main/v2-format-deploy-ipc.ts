import type { IpcMain } from "electron";
import { parseDeployScope } from "../../content-v3-deploy/main/v3-deploy-ipc.js";
import type { V2FormatDeployService } from "./v2-format-deploy-service.js";
import { parseEnvironmentTarget } from "../../../shared/domain/environments.js";

const target = parseEnvironmentTarget;

export function registerV2FormatDeployIpc(ipcMain: IpcMain, service: V2FormatDeployService) {
  ipcMain.handle("content-v2-format:state", (_event, value: unknown) => service.state(target(value)));
  ipcMain.handle("content-v2-format:verify", (_event, value: unknown) => service.verify(target(value)));
  ipcMain.handle("content-v2-format:preview", (_event, value: unknown, quizId: unknown) => {
    if (typeof quizId !== "string" || !quizId) throw new Error("A quiz id is required.");
    return service.preview(target(value), quizId);
  });
  ipcMain.handle("content-v2-format:deploy", (_event, value: unknown, scope: unknown) => service.deploy(target(value), parseDeployScope(scope)));
}
