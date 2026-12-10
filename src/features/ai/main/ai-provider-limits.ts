import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AiCliProviderId } from "../../../shared/domain/ai-cli-provider.js";

/**
 * When a usage limit lifts, from the provider's own message: a Unix time ("limit reached|1796881501"),
 * a clock time ("try again at 12:45 PM", "resets 3pm") or a duration ("try again in 2 hours").
 */
export function usageLimitResetMs(message: string, now = Date.now()): number | undefined {
  const epoch = message.match(/limit reached\|(\d{10})\b/i);
  if (epoch) return Number(epoch[1]) * 1000;
  const after = message.match(/(?:try again|resets?)\s+in\s+(\d+)\s*(minute|min|hour|hr|day)s?\b/i);
  if (after) return now + Number(after[1]) * ({ minute: 60_000, min: 60_000, hour: 3_600_000, hr: 3_600_000, day: 86_400_000 } as Record<string, number>)[after[2].toLowerCase()];
  const clock = message.match(/(?:try again (?:at|after)|resets?(?: at)?)\s+(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i);
  if (!clock) return undefined;
  let hours = Number(clock[1]) % (clock[3] ? 12 : 24);
  if (clock[3]?.toLowerCase().startsWith("p")) hours += 12;
  const reset = new Date(now);
  reset.setHours(hours, Number(clock[2] ?? 0), 0, 0);
  // A clock time already past today means tomorrow.
  if (reset.getTime() <= now - 60_000) reset.setDate(reset.getDate() + 1);
  return reset.getTime();
}

export type StoredProviderFailure = { message: string; at: number; until?: number };
type FailureFile = Partial<Record<AiCliProviderId, StoredProviderFailure>>;

let storePath: string | undefined;

/** Keeps known outages in the app's data folder, so a usage limit is still shown after Tools restarts. */
export async function loadProviderFailures(directory: string): Promise<FailureFile> {
  storePath = path.join(directory, "ai-provider-limits.json");
  const parsed = await fs.readFile(storePath, "utf8").then(text => JSON.parse(text) as FailureFile).catch(() => ({}));
  const now = Date.now();
  return Object.fromEntries(Object.entries(parsed).filter(([, failure]) => failure?.until && failure.until > now)) as FailureFile;
}

/** Saves only failures with a known end time; the rest are short cooldowns that need not outlive a restart. */
export function saveProviderFailures(failures: FailureFile) {
  if (!storePath) return;
  const lasting = Object.fromEntries(Object.entries(failures).filter(([, failure]) => failure?.until));
  void fs.writeFile(storePath, `${JSON.stringify(lasting, null, 2)}\n`).catch(cause =>
    console.error("[GetGo Tools][AI providers] Could not save usage limits", cause));
}

type CodexRateWindow = { used_percent?: number; resets_at?: number } | null | undefined;

/**
 * Codex writes its latest rate-limit snapshot into each session log, including sessions from the Codex app.
 * Reads the newest few logs and returns when a full limit window resets, without starting Codex.
 */
export async function codexUsageLimitResetMs(now = Date.now(), home = os.homedir()): Promise<number | undefined> {
  const files: Array<{ file: string; mtime: number }> = [];
  for (const offset of [0, 1]) {
    const day = new Date(now - offset * 86_400_000);
    const dir = path.join(home, ".codex", "sessions", String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0"));
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      if (!name.endsWith(".jsonl")) continue;
      const stat = await fs.stat(path.join(dir, name)).catch(() => undefined);
      if (stat) files.push({ file: path.join(dir, name), mtime: stat.mtimeMs });
    }
  }
  for (const { file } of files.sort((a, b) => b.mtime - a.mtime).slice(0, 3)) {
    const windows = await latestCodexRateWindows(file);
    if (!windows) continue;
    const full = windows.filter(window => (window?.used_percent ?? 0) >= 100 && (window?.resets_at ?? 0) * 1000 > now);
    return full.length ? Math.max(...full.map(window => window!.resets_at! * 1000)) : undefined;
  }
  return undefined;
}

async function latestCodexRateWindows(file: string): Promise<CodexRateWindow[] | undefined> {
  const handle = await fs.open(file, "r").catch(() => undefined);
  if (!handle) return undefined;
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, 256 * 1024);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const lines = buffer.toString("utf8").split("\n").reverse();
    for (const line of lines) {
      if (!line.includes("\"rate_limits\"")) continue;
      try {
        const limits = (JSON.parse(line) as { payload?: { rate_limits?: { limit_id?: string; primary?: CodexRateWindow; secondary?: CodexRateWindow } } }).payload?.rate_limits;
        if (limits && limits.limit_id === "codex") return [limits.primary, limits.secondary];
      } catch { /* A partial first line from the tail read. */ }
    }
    return undefined;
  } finally {
    await handle.close();
  }
}
