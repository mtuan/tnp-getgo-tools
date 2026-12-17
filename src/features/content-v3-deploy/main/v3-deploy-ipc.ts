import type { IpcMain } from "electron";
import type { ContentV3DeployScope, ContentV3DeployTarget, ContentV3ItemRef } from "../domain/content-v3-deploy.js";
import type { ContentV3DeployService } from "./v3-deploy-service.js";

const idPattern = /^[a-z0-9][a-z0-9_-]*$/;

function target(value: unknown): ContentV3DeployTarget {
  if (value !== "development" && value !== "staging" && value !== "production") throw new Error("Choose Dev, Staging or Prod.");
  return value;
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && idPattern.test(item))) throw new Error("Invalid item list.");
  return value as string[];
}

export function parseDeployScope(value: unknown): ContentV3DeployScope {
  const input = value as { kind?: unknown; folderId?: unknown; folderIds?: unknown; quizIds?: unknown } | null;
  if (input?.kind === "all-changes") return { kind: "all-changes" };
  if (input?.kind === "folder" && typeof input.folderId === "string" && idPattern.test(input.folderId)) return { kind: "folder", folderId: input.folderId };
  if (input?.kind === "items") return { kind: "items", folderIds: ids(input.folderIds), quizIds: ids(input.quizIds) };
  throw new Error("Invalid deploy scope.");
}

export function registerContentV3DeployIpc(ipcMain: IpcMain, service: ContentV3DeployService) {
  ipcMain.handle("content-v3-deploy:state", (_event, value: unknown) => service.state(target(value)));
  ipcMain.handle("content-v3-deploy:verify", (_event, value: unknown) => service.verify(target(value)));
  ipcMain.handle("content-v3-deploy:deploy", (_event, value: unknown, scopeValue: unknown) => service.deploy(target(value), parseDeployScope(scopeValue)));
  ipcMain.handle("content-v3-deploy:preview", (_event, value: unknown, quizId: unknown) => {
    if (typeof quizId !== "string" || !idPattern.test(quizId)) throw new Error("Invalid quiz ID.");
    return service.preview(target(value), quizId);
  });
  ipcMain.handle("content-v3-deploy:hidden", (_event, value: unknown, itemsValue: unknown, hidden: unknown) => {
    const items = Array.isArray(itemsValue) ? itemsValue as ContentV3ItemRef[] : [];
    if (!items.length || !items.every((item) => (item?.kind === "folder" || item?.kind === "quiz") && typeof item.id === "string" && idPattern.test(item.id)) || typeof hidden !== "boolean")
      throw new Error("Invalid hide request.");
    return service.setHidden(target(value), items.map(({ kind, id }) => ({ kind, id })), hidden);
  });
}
