export function conversationProcessingTime(startedAt?: string, finishedAt?: string): number | undefined {
  if (!startedAt || !finishedAt) return;
  const duration = Date.parse(finishedAt) - Date.parse(startedAt);
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined;
}
