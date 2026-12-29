import type { IpcMain } from "electron";
import type { V2FormatDeployService } from "../../content-v2-format-deploy/main/v2-format-deploy-service.js";
import type { ContentV3DeployService } from "../../content-v3-deploy/main/v3-deploy-service.js";
import { parseEnvironmentTarget } from "../../../shared/domain/environments.js";
import type { MarketAccess } from "../domain/market-catalog.js";
import type { LocalMarketService } from "./local-market-service.js";
import type { MarketPreviewService } from "./market-preview-service.js";

function documentId(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 200 || value.includes("/") || value === "." || value === "..") throw new Error("Invalid topic or quiz ID.");
  return value;
}

export function registerMarketPreviewIpc(ipcMain: IpcMain, service: MarketPreviewService, published: Pick<V2FormatDeployService, "preview">, publishedV3: Pick<ContentV3DeployService, "preview">, local: LocalMarketService) {
  ipcMain.handle("market-preview:local", () => local.catalog());
  ipcMain.handle("market-preview:local-quiz", (_event, quizId: unknown) => local.preview(documentId(quizId)));
  ipcMain.handle("market-preview:catalog", (_event, target: unknown) => service.catalog(parseEnvironmentTarget(target)));
  ipcMain.handle("market-preview:quizzes", (_event, target: unknown, topicId: unknown, access: unknown) => {
    if (access !== "free" && access !== "subscription" && access !== "paid") throw new Error("Invalid topic access.");
    return service.quizzes(parseEnvironmentTarget(target), documentId(topicId), access satisfies MarketAccess);
  });
  ipcMain.handle("market-preview:quiz", async (_event, target: unknown, topicId: unknown, quizId: unknown) => {
    const [environment, topic, quiz] = [parseEnvironmentTarget(target), documentId(topicId), documentId(quizId)];
    return await service.playsFromV3(environment, quiz) ? publishedV3.preview(environment, quiz) : published.preview(environment, quiz, topic);
  });
}
