import { randomUUID } from "node:crypto";
import type { IpcMain, WebContents } from "electron";
import type { DynamicValidationInput, DynamicValidationResult } from "../../../shared/domain/models.js";

export type DynamicPreviewValidator = (input: DynamicValidationInput) => Promise<DynamicValidationResult>;

export function createDynamicPreviewValidator(ipcMain: IpcMain, getRenderer: () => WebContents | undefined): DynamicPreviewValidator {
  return input => new Promise((resolve, reject) => {
    const renderer = getRenderer();
    if (!renderer || renderer.isDestroyed()) {
      reject(new Error("The question preview renderer is unavailable. Reopen GetGo Tools and retry."));
      return;
    }
    const request = randomUUID();
    const channel = "ai:dynamic-preview-validation-result";
    const cleanup = () => {
      clearTimeout(timer);
      ipcMain.removeListener(channel, onResult);
    };
    const onResult = (event: Electron.IpcMainEvent, id: unknown, result: DynamicValidationResult | null, error?: string) => {
      if (event.sender !== renderer || id !== request) return;
      cleanup();
      if (result) resolve(result);
      else reject(new Error(error ?? "The question preview renderer could not run validation."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The question preview renderer did not respond to validation. Retry the migration."));
    }, 30_000);
    ipcMain.on(channel, onResult);
    try {
      renderer.send("ai:validate-dynamic-preview", request, input);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
