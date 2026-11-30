import type { BackgroundJob } from "../../../shared/domain/models";

export const activeJob = (job: BackgroundJob) => ["queued", "running", "paused"].includes(job.status);

export function jobDuration(job: Pick<BackgroundJob, "startedAt" | "finishedAt" | "createdAt">, now = Date.now()): string {
  const start = Date.parse(job.startedAt ?? job.createdAt);
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function relativeJobTime(value: string, locale: "en" | "vi", now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(value)) / 1000));
  if (seconds < 60) return locale === "vi" ? "vừa xong" : "just now";
  if (seconds < 3600) return locale === "vi" ? `${Math.floor(seconds / 60)} phút trước` : `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return locale === "vi" ? `${Math.floor(seconds / 3600)} giờ trước` : `${Math.floor(seconds / 3600)}h ago`;
  return new Date(value).toLocaleDateString(locale);
}
