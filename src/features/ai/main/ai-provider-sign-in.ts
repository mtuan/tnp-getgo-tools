import { execFile } from "node:child_process";
import { app, type IpcMain } from "electron";
import { aiCliProviderIds, type AiCliProviderId } from "../../../shared/domain/ai-cli-provider.js";
import { findClaudeAuthCommand, findCliCommand } from "./cli-commands.js";
import { clearCliProviderFailure, restoreCliProviderFailures } from "./cli-ai-provider.js";
import { aiProviderStatuses, invalidateAiProviderStatuses } from "./ai-provider-status.js";

const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
const appleScriptString = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** The interactive command that signs a provider in. Older Claude Code releases only offer the /login slash command. */
export async function aiProviderSignInCommand(provider: AiCliProviderId): Promise<string> {
  const command = await findCliCommand(provider);
  if (!command) throw new Error(`${provider === "codex" ? "Codex" : "Claude Code"} is not installed on this Mac.`);
  if (provider === "codex") return `${shellQuote(command)} login`;
  const authCommand = await findClaudeAuthCommand();
  return authCommand ? `${shellQuote(authCommand)} auth login` : `${shellQuote(command)} /login`;
}

/** Opens Terminal running the sign-in command, so the user can finish the browser sign-in there. */
async function openSignInTerminal(provider: AiCliProviderId): Promise<void> {
  if (process.platform !== "darwin") throw new Error("Automatic sign-in is only available on macOS.");
  const command = await aiProviderSignInCommand(provider);
  const script = [
    'tell application "Terminal"',
    "activate",
    `do script ${appleScriptString(command)}`,
    "end tell",
  ].join("\n");
  await new Promise<void>((resolve, reject) => execFile("osascript", ["-e", script], error => error ? reject(error) : resolve()));
}

export function registerAiProviderSignInIpc(ipcMain: IpcMain) {
  ipcMain.handle("ai:provider-sign-in", (_event, provider: unknown) => {
    if (!aiCliProviderIds.includes(provider as AiCliProviderId)) throw new Error("Invalid AI provider.");
    clearCliProviderFailure(provider as AiCliProviderId);
    invalidateAiProviderStatuses();
    return openSignInTerminal(provider as AiCliProviderId);
  });
  const restored = restoreCliProviderFailures(app.getPath("userData")).catch(cause =>
    console.error("[GetGo Tools][AI providers] Could not restore usage limits", cause));
  ipcMain.handle("ai:provider-status", () => restored.then(() => aiProviderStatuses()));
  // Warm the status cache after startup settles, so the picker shows real statuses the first time it opens.
  setTimeout(() => void restored.then(() => aiProviderStatuses()), 10_000).unref?.();
}
