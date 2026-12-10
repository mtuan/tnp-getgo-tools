import type { GetGoStructuredAiRequest, GetGoStructuredAiResponse } from "@tnp/getgo-logics/authoring";
import {
  aiCliProviderIds,
  aiCliProviderLabels,
  type AiCliProviderId,
  type AiCliProviderPreference,
} from "../../../shared/domain/ai-cli-provider.js";
import { isAiServiceUnavailableError } from "./ai-service-availability.js";
import { ClaudeCodeCliAiProvider } from "./claude-code-cli-ai.js";
import { CodexCliAiProvider } from "./codex-cli-ai.js";
import { classifyAiProviderFailure } from "../../../shared/domain/ai-provider-failure.js";
import { loadProviderFailures, saveProviderFailures, usageLimitResetMs, type StoredProviderFailure } from "./ai-provider-limits.js";
import { findCliCommand } from "./cli-commands.js";

/** A local CLI agent that returns structured output for a GetGo AI request. */
export interface CliAiProvider {
  generate(request: GetGoStructuredAiRequest, onActivity?: (message: string) => void): Promise<GetGoStructuredAiResponse>;
  cancel(): void;
}

/** Reported when a request starts on a provider, including after an automatic switch. */
export type CliAiProviderEvent = { provider: AiCliProviderId; switchedFrom?: AiCliProviderId; reason?: string };

export type CliAiProviderOptions = {
  preference?: () => AiCliProviderPreference | Promise<AiCliProviderPreference>;
  onProvider?: (event: CliAiProviderEvent) => void;
  providers?: Partial<Record<AiCliProviderId, CliAiProvider>>;
  isInstalled?: (provider: AiCliProviderId) => Promise<boolean>;
};

export const unavailableCooldownMs = 10 * 60_000;
/** Shared across jobs so Auto stops trying a provider that just ran out of service. */
const unavailableUntil = new Map<AiCliProviderId, number>();

/** The last out-of-service error per provider, shown as its status until it succeeds or the user signs in. */
const recentFailures = new Map<AiCliProviderId, StoredProviderFailure>();

export function resetCliProviderAvailability() {
  unavailableUntil.clear();
  recentFailures.clear();
}

/** Restores usage limits saved before Tools restarted, so Auto keeps skipping that provider until it resets. */
export async function restoreCliProviderFailures(directory: string) {
  for (const [provider, failure] of Object.entries(await loadProviderFailures(directory)) as Array<[AiCliProviderId, StoredProviderFailure]>) {
    recentFailures.set(provider, failure);
    unavailableUntil.set(provider, failure.until!);
  }
}

function recordFailure(provider: AiCliProviderId, message: string) {
  const at = Date.now();
  const limited = classifyAiProviderFailure(message)?.some(failure => failure.kind === "usage-limit");
  const until = limited ? usageLimitResetMs(message, at) : undefined;
  recentFailures.set(provider, { message, at, ...(until ? { until } : {}) });
  unavailableUntil.set(provider, Math.max(at + unavailableCooldownMs, until ?? 0));
  saveProviderFailures(Object.fromEntries(recentFailures));
}

export function recentCliProviderFailure(provider: AiCliProviderId) {
  return recentFailures.get(provider);
}

export function clearCliProviderFailure(provider: AiCliProviderId) {
  const had = recentFailures.delete(provider);
  unavailableUntil.delete(provider);
  if (had) saveProviderFailures(Object.fromEntries(recentFailures));
}

const commandInstalled = async (provider: AiCliProviderId) => Boolean(await findCliCommand(provider));

function firstLine(cause: unknown): string {
  return (cause instanceof Error ? cause.message : String(cause)).split("\n")[0].slice(0, 400);
}

/**
 * Runs each request on the preferred CLI provider. In Auto mode it starts with an installed provider that has not
 * recently been out of service, and retries on the other provider only when the failure is a service outage
 * (missing CLI, expired sign-in, rate or usage limit, overload). Content errors are returned unchanged.
 */
export class CliAiProviderRouter implements CliAiProvider {
  private readonly providers: Record<AiCliProviderId, CliAiProvider>;
  private cancelled = false;

  constructor(workspacePath: string, private readonly options: CliAiProviderOptions = {}) {
    this.providers = {
      codex: options.providers?.codex ?? new CodexCliAiProvider(workspacePath),
      "claude-code": options.providers?.["claude-code"] ?? new ClaudeCodeCliAiProvider(workspacePath),
    };
  }

  cancel() {
    this.cancelled = true;
    for (const provider of Object.values(this.providers)) provider.cancel();
  }

  async generate(request: GetGoStructuredAiRequest, onActivity?: (message: string) => void): Promise<GetGoStructuredAiResponse> {
    this.cancelled = false;
    const order = await this.order();
    let switchedFrom: AiCliProviderId | undefined;
    let reason: string | undefined;
    const failures: string[] = [];
    for (const [index, provider] of order.entries()) {
      this.options.onProvider?.({ provider, switchedFrom, reason });
      try {
        const response = await this.providers[provider].generate(request, onActivity);
        clearCliProviderFailure(provider);
        return response;
      } catch (cause) {
        const next = order[index + 1];
        if (this.cancelled || !isAiServiceUnavailableError(cause)) throw cause;
        recordFailure(provider, cause instanceof Error ? cause.message : String(cause));
        reason = firstLine(cause);
        failures.push(`${aiCliProviderLabels[provider]}: ${reason}`);
        if (!next) throw failures.length > 1
          ? new Error(["No AI provider is available.", ...failures].join("\n"), { cause })
          : new Error(`${aiCliProviderLabels[provider]}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
        switchedFrom = provider;
        onActivity?.(`${aiCliProviderLabels[provider]} is unavailable (${reason}). Switching to ${aiCliProviderLabels[next]}.`);
      }
    }
    throw new Error("No AI provider is available.");
  }

  private async order(): Promise<AiCliProviderId[]> {
    const preference = await (this.options.preference?.() ?? "codex");
    if (preference !== "auto") return [preference];
    const isInstalled = this.options.isInstalled ?? commandInstalled;
    const now = Date.now();
    const ranked = await Promise.all(aiCliProviderIds.map(async (provider, index) => ({
      provider,
      score: (await isInstalled(provider) ? 0 : 2) + ((unavailableUntil.get(provider) ?? 0) > now ? 1 : 0),
      index,
    })));
    return ranked.sort((a, b) => a.score - b.score || a.index - b.index).map(item => item.provider);
  }
}
