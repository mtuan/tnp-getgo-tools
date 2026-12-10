import { aiCliProviderIds, type AiCliProviderId, type AiProviderStatus } from "../../../shared/domain/ai-cli-provider.js";
import { classifyAiProviderFailure } from "../../../shared/domain/ai-provider-failure.js";
import { clearCliProviderFailure, recentCliProviderFailure, unavailableCooldownMs } from "./cli-ai-provider.js";
import { codexUsageLimitResetMs } from "./ai-provider-limits.js";
import { findClaudeAuthCommand, findCliCommand, runCliCommand } from "./cli-commands.js";

/** Asks the CLI whether it is signed in; undefined when this CLI cannot tell. */
async function signedIn(provider: AiCliProviderId, command: string): Promise<boolean | undefined> {
  if (provider === "codex") {
    const result = await runCliCommand(command, ["login", "status"], 20_000);
    return result.code === null ? undefined : result.code === 0 && /logged in/i.test(result.output);
  }
  const authCommand = await findClaudeAuthCommand();
  if (!authCommand) return undefined;
  const result = await runCliCommand(authCommand, ["auth", "status"], 20_000);
  const match = result.output.match(/"loggedIn"\s*:\s*(true|false)/);
  return match ? match[1] === "true" : result.code === null ? undefined : result.code === 0;
}

export async function aiProviderStatus(provider: AiCliProviderId): Promise<AiProviderStatus> {
  const command = await findCliCommand(provider);
  if (!command) return { state: "not-installed" };
  const loggedIn = await signedIn(provider, command);
  if (loggedIn === false) return { state: "signed-out" };
  const now = Date.now();
  const failure = recentCliProviderFailure(provider);
  const kind = failure && classifyAiProviderFailure(failure.message)?.[0];
  if (failure && kind) {
    if (kind.kind === "signed-out" && loggedIn) clearCliProviderFailure(provider);
    else if (kind.kind === "signed-out") return { state: "signed-out" };
    else if (failure.until ? failure.until > now : now - failure.at < unavailableCooldownMs)
      return kind.kind === "usage-limit" ? { state: "usage-limit", resetsAtMs: failure.until, resetsAt: kind.resetsAt } : { state: "unavailable" };
    else if (failure.until) clearCliProviderFailure(provider);
  }
  // Codex also records its limits while the Codex app is used, so a limit can be known before a Tools job hits it.
  const codexReset = provider === "codex" ? await codexUsageLimitResetMs(now) : undefined;
  if (codexReset) return { state: "usage-limit", resetsAtMs: codexReset };
  return { state: "ready" };
}

const statusTimeoutMs = 20_000;
const cacheMs = 30_000;
let cached: { at: number; value: Promise<Record<AiCliProviderId, AiProviderStatus>> } | undefined;

function withTimeout(provider: AiCliProviderId): Promise<AiProviderStatus> {
  return Promise.race([
    aiProviderStatus(provider).catch((cause): AiProviderStatus => {
      console.error(`[GetGo Tools][AI providers] ${provider} status check failed`, cause);
      return { state: "unknown" };
    }),
    new Promise<AiProviderStatus>(resolve => setTimeout(() => resolve({ state: "unknown" }), statusTimeoutMs)),
  ]);
}

/** Statuses for the provider picker; checks run in parallel, are capped in time and shared for a few seconds. */
export function aiProviderStatuses(): Promise<Record<AiCliProviderId, AiProviderStatus>> {
  if (cached && Date.now() - cached.at < cacheMs) return cached.value;
  const startedAt = Date.now();
  const value = Promise.all(aiCliProviderIds.map(async provider => [provider, await withTimeout(provider)] as const))
    .then(entries => {
      const statuses = Object.fromEntries(entries) as Record<AiCliProviderId, AiProviderStatus>;
      console.info(`[GetGo Tools][AI providers] Status checked in ${Date.now() - startedAt} ms`, JSON.stringify(statuses));
      return statuses;
    });
  cached = { at: startedAt, value };
  // A check that could not finish is retried on the next request instead of being reused.
  void value.then(statuses => {
    if (Object.values(statuses).some(status => status.state === "unknown") && cached?.value === value) cached = undefined;
  });
  return value;
}

/** Forgets cached statuses, for example after the user starts a sign-in. */
export function invalidateAiProviderStatuses() {
  cached = undefined;
}
