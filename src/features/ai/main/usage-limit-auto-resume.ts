import { aiCliProviderIds } from "../../../shared/domain/ai-cli-provider.js";
import { classifyAiProviderFailure } from "../../../shared/domain/ai-provider-failure.js";
import { usageLimitResetMs } from "./ai-provider-limits.js";
import { recentCliProviderFailure } from "./cli-ai-provider.js";

/** A job resumes this long after the provider's reset time, so the limit has surely lifted. */
export const autoResumeDelayMs = 2 * 60_000;
/** A job that hits the limit again after the reset waits at least this long, so a stale reset time cannot loop. */
export const autoResumeRetryFloorMs = 15 * 60_000;
/** Jobs that failed on a usage limit before this feature loaded are picked up on start only within this window. */
export const autoResumeAdoptWindowMs = 6 * 60 * 60_000;

const usageLimitWording = /usage limit|(?:five|5)[ -]?hour limit|weekly limit|limit reached|you(?:'ve| have) hit (?:your|the) (?:\w+ )?limit/i;

/**
 * When a job that stopped on a usage limit should resume: a little after the reset time the provider wrote
 * ("resets 2:10am", "try again at 2:10 AM", a Unix time), or after the reset saved for that provider.
 * Undefined when the error is not a usage limit or no reset time is known. `failedAt` reads clock times
 * relative to when the job failed, so a restart after midnight does not move "2:10am" to the next day.
 */
export function usageLimitResumeAt(message: string | undefined, failedAt = Date.now()): number | undefined {
  if (!message) return undefined;
  // Job errors often wrap the provider's message ("Static import failed: …"), so the wording counts anywhere in it.
  const limited = classifyAiProviderFailure(message)?.some(failure => failure.kind === "usage-limit") || usageLimitWording.test(message);
  if (!limited) return undefined;
  const written = message.split("\n").map(line => /limit|resets?|try again/i.test(line) ? usageLimitResetMs(line, failedAt) : undefined)
    .filter((value): value is number => typeof value === "number");
  const saved = aiCliProviderIds.map(provider => recentCliProviderFailure(provider)?.until)
    .filter((value): value is number => typeof value === "number" && value > failedAt - 60_000);
  const resets = written.length ? written : saved;
  if (!resets.length) return undefined;
  return Math.min(...resets) + autoResumeDelayMs;
}

/** The resume time for a job that just failed: never in the past, so a stale reset cannot retry in a loop. */
export function liveUsageLimitResumeAt(message: string | undefined, now = Date.now()): number | undefined {
  const at = usageLimitResumeAt(message, now);
  if (at === undefined) return undefined;
  return at > now ? at : now + autoResumeRetryFloorMs;
}

/** One timer per waiting job; fires the manager's resume at the job's time and survives no restart (load re-arms it). */
export class AutoResumeTimers {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly onDue: (jobId: string) => Promise<unknown>) {}

  set(jobId: string, at: string | number) {
    this.clear(jobId);
    const due = typeof at === "number" ? at : Date.parse(at);
    if (!Number.isFinite(due)) return;
    // setTimeout holds at most about 24 days; onDue re-arms a job whose time is still ahead.
    const timer = setTimeout(() => {
      this.timers.delete(jobId);
      void this.onDue(jobId).catch(cause => console.error("[GetGo Tools][Jobs] Could not resume job after usage limit", cause));
    }, Math.min(Math.max(0, due - Date.now()), 2_000_000_000));
    timer.unref?.();
    this.timers.set(jobId, timer);
  }

  clear(jobId: string) {
    const timer = this.timers.get(jobId);
    if (timer) clearTimeout(timer);
    this.timers.delete(jobId);
  }
}
