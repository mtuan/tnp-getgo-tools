const lastContestKey = "getgo-tools:market-preview-reviewed-contest";
/** Shown until a contest has been chosen: the one with the most fully reviewed quizzes, so the preview is not empty. */
const firstContest = "IKMC";

/** The contest the sidebar's Market preview link opens: the last one previewed. */
export function lastMarketContest(storage?: Pick<Storage, "getItem">): string {
  try { return (storage ?? localStorage).getItem(lastContestKey) || firstContest; }
  catch { return firstContest; }
}

export function rememberMarketContest(folder: string, storage?: Pick<Storage, "setItem">): void {
  try { (storage ?? localStorage).setItem(lastContestKey, folder); }
  catch { /* Storage can be unavailable in hardened renderer sessions. */ }
}
