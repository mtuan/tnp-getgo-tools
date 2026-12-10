/** Local command-line AI agents that can run Tools AI jobs. */
export type AiCliProviderId = "codex" | "claude-code";
/** The user's provider choice. Auto picks an available provider and switches when one is out of service. */
export type AiCliProviderPreference = AiCliProviderId | "auto";

export const aiCliProviderIds: readonly AiCliProviderId[] = ["codex", "claude-code"];
export const aiCliProviderPreferences: readonly AiCliProviderPreference[] = ["auto", "codex", "claude-code"];

/** Product names are not translated. */
export const aiCliProviderLabels: Record<AiCliProviderId, string> = {
  codex: "Codex",
  "claude-code": "Claude Code",
};

/** Model identifiers stored in AI responses, used to recognize skill-generated output. */
export const aiCliProviderModels: Record<AiCliProviderId, string> = {
  codex: "codex-cli",
  "claude-code": "claude-code-cli",
};

export function isAiCliProviderPreference(value: unknown): value is AiCliProviderPreference {
  return aiCliProviderPreferences.includes(value as AiCliProviderPreference);
}

export function isAiCliModel(model: unknown): boolean {
  return Object.values(aiCliProviderModels).includes(model as string);
}

/** A short, ordered, duplicate-free label such as "Codex → Claude Code". */
export function aiCliProvidersLabel(providers: readonly AiCliProviderId[] | undefined): string | undefined {
  if (!providers?.length) return undefined;
  return [...new Set(providers)].map(provider => aiCliProviderLabels[provider]).join(" → ");
}

/** What the provider picker shows next to each provider. */
export type AiProviderState = "ready" | "signed-out" | "usage-limit" | "not-installed" | "unavailable" | "unknown";
/** resetsAtMs is when a usage limit lifts; resetsAt is the provider's own wording when no exact time is known. */
export type AiProviderStatus = { state: AiProviderState; resetsAt?: string; resetsAtMs?: number };

declare module "./models.js" {
  interface AppSettings {
    aiCliProvider: AiCliProviderPreference;
  }
  interface DynamicQuestionAiJob {
    /** CLI providers that ran this job, in the order they were first used. */
    aiProviders?: AiCliProviderId[];
  }
  interface AiMigrationJob {
    aiProviders?: AiCliProviderId[];
  }
  interface BackgroundJob {
    aiProviders?: AiCliProviderId[];
  }
  interface DesktopApi {
    setAiCliProvider(provider: AiCliProviderPreference): Promise<AppSettings>;
    /** Opens Terminal running the provider's sign-in command. */
    signInAiProvider(provider: AiCliProviderId): Promise<void>;
    getAiProviderStatuses(): Promise<Record<AiCliProviderId, AiProviderStatus>>;
  }
}
