/**
 * When each contest's rounds take place for students in Vietnam. Dates are calendar days in Vietnam, written as
 * "2027-03-21", or "2027-04" when only the month is known.
 */

export interface LocalizedText { en: string; vi: string }

/** "announced": the date is given as set. "expected": its source says it may change, or only another site gives it. */
export type RoundDateStatus = "announced" | "expected";
export type RoundFormat = "online" | "in-person" | "either";

export interface ScheduleRound {
  id: string;
  name: LocalizedText;
  /** The first day (or month); absent when no date is announced or its sources disagree. */
  from?: string;
  /** The last day, when the round takes several. */
  to?: string;
  status?: RoundDateStatus;
  /** The last day to register, when a source gives one. */
  registerBy?: string;
  format?: RoundFormat;
  place?: LocalizedText;
  note?: LocalizedText;
  source: { url: string; /** The organiser's own page, not a news or course site's. */ official: boolean };
}

export interface ContestSchedule {
  /** The contest's folder name on the Contests page, in capitals. */
  contest: string;
  organiser?: string;
  /** The pages the daily check reads for new dates. */
  watch?: Array<{ url: string; official: boolean }>;
  rounds: ScheduleRound[];
}

const lastDayOfMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** The round's last day; the month's last day when only the month is known. */
export function roundEnd(round: ScheduleRound): string | undefined {
  const end = round.to ?? round.from;
  return end && (end.length === 7 ? lastDayOfMonth(end) : end);
}

export const isPastRound = (round: ScheduleRound, today: string) => (roundEnd(round) ?? today) < today;

/** Today's date in Vietnam, wherever the computer is. */
export const vietnamToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** The first dated round that is not over. */
export function nextRound(schedule: ContestSchedule, today: string): ScheduleRound | undefined {
  return schedule.rounds.filter(round => round.from && !isPastRound(round, today)).sort((a, b) => a.from!.localeCompare(b.from!))[0];
}

/** Orders rounds by when they start; one with only a month known comes after that month's exact days. */
export const roundSortValue = (round: ScheduleRound | undefined): number | undefined =>
  round?.from ? Number((round.from.length === 7 ? `${round.from}-99` : round.from).replaceAll("-", "")) : undefined;

/** A day ("2027-03-21") or month ("2027-04") in the interface language, as a calendar date with no time zone shift. */
export const formatScheduleDate = (value: string, language: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).format(new Date(value.length === 7 ? `${value}-01` : value));

/** Whether the round takes place, at least partly, in the month ("2027-01"). */
export const isInMonth = (round: ScheduleRound, month: string) =>
  Boolean(round.from && round.from.slice(0, 7) <= month && roundEnd(round)!.slice(0, 7) >= month);

/** Every month from the first round to the last, without gaps; with `since`, none before that day's month. */
export function scheduleMonths(schedules: ContestSchedule[], since?: string): string[] {
  const rounds = schedules.flatMap(schedule => schedule.rounds).filter(round => round.from);
  if (!rounds.length) return [];
  const first = rounds.map(round => round.from!.slice(0, 7)).sort()[0];
  const last = rounds.map(round => roundEnd(round)!.slice(0, 7)).sort().pop()!;
  const months: string[] = [];
  let month = since && since.slice(0, 7) > first ? since.slice(0, 7) : first;
  while (month <= last) {
    months.push(month);
    const [year, number] = month.split("-").map(Number);
    month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
  }
  return months;
}

/** A row per schedule and per contest without one, the soonest next round first, those with none to come last. */
export function scheduleRows(schedules: ContestSchedule[], contests: string[], today: string): ContestSchedule[] {
  const known = new Set(schedules.map(schedule => schedule.contest));
  const rows = [...schedules, ...contests.map(name => name.toUpperCase()).filter(name => !known.has(name)).map(contest => ({ contest, rounds: [] }))];
  const key = (row: ContestSchedule) => nextRound(row, today)?.from ?? "9999";
  return rows.sort((a, b) => key(a).localeCompare(key(b)) || a.contest.localeCompare(b.contest));
}
