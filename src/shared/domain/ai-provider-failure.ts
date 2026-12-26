import { aiCliProviderLabels, type AiCliProviderId } from "./ai-cli-provider.js";

export type AiProviderFailureKind = "usage-limit" | "signed-out" | "not-installed" | "not-configured" | "service-down" | "refused";
export type AiProviderFailure = { kind: AiProviderFailureKind; provider?: AiCliProviderId; resetsAt?: string; reason?: string };

const patterns: Array<[AiProviderFailureKind, RegExp]> = [
  ["refused", /\bhas refused \d+ questions in a row \(/],
  ["not-installed", /\bcli could not start\b|\bENOENT\b/i],
  ["not-configured", /\bnot configured\b/i],
  ["signed-out", /please run \/login|not (?:logged|signed) in|please (?:log|sign) ?in|token (?:is |has )?(?:been )?(?:expired|invalid|revoked)|access token is invalid|session (?:has )?expired|failed to authenticate|authentication (?:failed|required|_error)|\b401\b|unauthorized|invalid[_ -]?api[_ -]?key/i],
  ["usage-limit", /usage limit|rate[_ -]?limit|weekly limit|(?:five|5)[ -]?hour limit|insufficient[_ -]?quota|quota (?:has been )?(?:exceeded|reached)|limit (?:has been )?reached|too many requests|\b429\b|credit balance is too low|hit your (?:current )?(?:usage |rate )?limit/i],
  ["service-down", /overloaded|temporarily unavailable|service (?:is )?unavailable|no capacity|api error:?\s*5\d\d|stream disconnected|\bE(?:CONNRESET|CONNREFUSED|NOTFOUND|TIMEDOUT|AI_AGAIN)\b/i],
];

/** Without a provider label, only these unmistakable provider messages count, so answers that mention "429" do not. */
const unlabelledSignals = /has refused \d+ questions in a row \(|cli could not start|local ai is not configured|please run \/login|failed to authenticate|session (?:has )?expired|usage limit|weekly limit|(?:five|5)[ -]?hour limit|rate_limit|insufficient_quota|overloaded_error|you(?:'ve| have) hit your/i;

const providerPrefixes: Array<[AiCliProviderId, RegExp]> = [
  ["codex", /^\s*Codex(?: CLI)?(?::|\s+(?:could|is|has|did|timed))/i],
  ["claude-code", /^\s*Claude Code(?: CLI)?(?::|\s+(?:could|is|has|did|timed))/i],
];

/** Finds when a usage limit resets, as written by the provider ("try again at 12:45 PM", "resets 3pm", or a Unix time). */
export function usageLimitResetText(message: string, locale = "en-US"): string | undefined {
  const epoch = message.match(/limit reached\|(\d{10})\b/i);
  if (epoch) return new Date(Number(epoch[1]) * 1000).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const written = message.match(/(?:try again (?:at|after|in)|resets?(?: at| in)?)\s+([^.\n·|()]{2,40})/i);
  return written?.[1].trim();
}

function classifyLine(line: string, locale?: string): AiProviderFailure | undefined {
  const kind = patterns.find(([, pattern]) => pattern.test(line))?.[0];
  if (!kind) return undefined;
  const provider = providerPrefixes.find(([, pattern]) => pattern.test(line))?.[0];
  return { kind, provider, ...(kind === "usage-limit" ? { resetsAt: usageLimitResetText(line, locale) } : {}),
    ...(kind === "refused" ? { reason: line.match(/in a row \(([^)]*)\)/)?.[1] } : {}) };
}

/**
 * Recognizes AI provider outages in a job error. Returns one entry per provider ("No AI provider is available."
 * lists each one), or undefined for ordinary content errors that need no provider action.
 */
export function classifyAiProviderFailure(message: string | undefined, locale?: string): AiProviderFailure[] | undefined {
  if (!message) return undefined;
  const lines = message.split("\n").filter(line => line.trim());
  const labelled = lines.filter(line => providerPrefixes.some(([, pattern]) => pattern.test(line)))
    .map(line => classifyLine(line, locale)).filter((failure): failure is AiProviderFailure => Boolean(failure));
  if (labelled.length) return labelled;
  const head = lines.slice(0, 6).join(" ");
  const failure = unlabelledSignals.test(head) ? classifyLine(head, locale) : undefined;
  return failure ? [failure] : undefined;
}

export type AiProviderFailureCopy = {
  provider: string;
  usageLimit: string;
  usageLimitResets: string;
  signedOut: string;
  notInstalled: string;
  notConfigured: string;
  serviceDown: string;
  refused: string;
};

/** One plain sentence per failure, for job lists and the AI chat. */
export function aiProviderFailureSentence(failure: AiProviderFailure, copy: AiProviderFailureCopy): string {
  const name = failure.provider ? aiCliProviderLabels[failure.provider] : copy.provider;
  const template = failure.kind === "usage-limit" ? failure.resetsAt ? copy.usageLimitResets : copy.usageLimit
    : failure.kind === "signed-out" ? copy.signedOut
    : failure.kind === "not-installed" ? copy.notInstalled
    : failure.kind === "not-configured" ? copy.notConfigured
    : failure.kind === "refused" ? copy.refused : copy.serviceDown;
  return template.replace("{provider}", name).replace("{time}", failure.resetsAt ?? "").replace("{reason}", failure.reason ?? "");
}
