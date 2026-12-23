import type { ContestSchedule, RoundDateStatus, ScheduleRound } from "./contest-schedule.js";
import { isPastRound, nextRound, vietnamToday } from "./contest-schedule.js";

/**
 * What the daily check finds on the watched pages, and which finds may change the schedule. The AI only points at a
 * date in a page's text; a find counts when its quote is really on that page and names the same day, month and year.
 */
export interface DateFind {
  contest: string;
  roundId: string;
  from: string;
  to?: string;
  /** The page gives the date as set, not as expected. */
  certain: boolean;
  url: string;
  official: boolean;
  quote: string;
}

/** The dated part of a round that a check may replace. */
export type RoundDate = Pick<ScheduleRound, "from" | "to" | "status" | "source">;
export interface RoundCheck {
  /** When a page about the round was last read, whether or not it gave a date. */
  checkedAt?: string;
  /** The date a check found; it stands in for the saved one. */
  date?: RoundDate & { foundAt: string; quote: string };
  /** Dates other pages give that differ from the one shown. */
  others?: Array<{ from: string; to?: string; url: string }>;
}
export interface ScheduleChange { at: string; contest: string; roundId: string; before: Pick<RoundDate, "from" | "to" | "status">; after: Pick<RoundDate, "from" | "to" | "status">; url: string }
/** By `roundKey`. */
export type RoundChecks = Record<string, RoundCheck>;

export const roundKey = (contest: string, roundId: string) => `${contest}/${roundId}`;

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();

const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Whether the text names the day ("2027-03-21") or month ("2027-04"), in the ways Vietnamese and English pages write dates. */
export function namesDate(text: string, date: string): boolean {
  const [year, month, day] = date.split("-");
  const value = plain(text);
  const name = monthNames[Number(month) - 1];
  const monthWord = `(?:${name}|${name.slice(0, 3)}\\.?|thang (?:0?${Number(month)}))`;
  const number = `0?${Number(month)}`;
  if (!day) return new RegExp(`(?<!\\d)(?:${monthWord}|${number})(?: nam)?[ ,/.-]*${year}(?!\\d)`).test(value);
  if (!new RegExp(`(?<!\\d)${year}(?!\\d)`).test(value)) return false;
  // "10–11/10/2026", "15 to 17 January 2027" and "January 15-17" name both days with one month.
  const dayNumber = `0?${Number(day)}`;
  const range = `(?: ?(?:-|–|—|to|den|va|and|&) ?\\d{1,2})?`;
  return [
    `(?<!\\d)${dayNumber}(?:st|nd|rd|th)?${range} ?[/.-] ?${number}(?!\\d)`,
    `(?<!\\d)${dayNumber}(?:st|nd|rd|th)?${range},? (?:of )?${monthWord}(?!\\d)`,
    `${monthWord} (?:\\d{1,2} ?(?:-|–|—|to|and|&) ?)?${dayNumber}(?!\\d)`,
    `(?<!\\d)${year}-${month}-${day}(?!\\d)`,
  ].some(pattern => new RegExp(pattern).test(value));
}

const dayPattern = /^20\d\d-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/;

/**
 * The finds among the AI's answers that hold up: for a round that was asked about, with a quote found word for word
 * on the page it names, giving that very date, from today to a year and a half ahead.
 */
export function verifiedFinds(answers: unknown, asked: ContestSchedule[], pages: Array<{ contest: string; url: string; official: boolean; text: string }>, today: string): DateFind[] {
  const limit = `${Number(today.slice(0, 4)) + 1}-12-31`;
  return (Array.isArray(answers) ? answers as Array<Record<string, unknown>> : []).flatMap(answer => {
    const { contest, roundId, from, url, quote } = answer ?? {};
    if (typeof contest !== "string" || typeof roundId !== "string" || typeof from !== "string" || typeof url !== "string" || typeof quote !== "string") return [];
    const to = typeof answer.to === "string" && answer.to && answer.to !== from ? answer.to : undefined;
    const page = pages.find(item => item.contest === contest && item.url === url);
    if (!page || !asked.find(item => item.contest === contest)?.rounds.some(round => round.id === roundId)) return [];
    if (!dayPattern.test(from) || (to && (!dayPattern.test(to) || to.length !== from.length || to < from))) return [];
    if (from.slice(0, 7) < today.slice(0, 7) || (from.length === 10 && (to ?? from) < today) || from > limit) return [];
    if (plain(quote).length < 6 || !plain(page.text).includes(plain(quote)) || !namesDate(quote, from) || (to && !namesDate(quote, to))) return [];
    return [{ contest, roundId, from, ...(to ? { to } : {}), certain: answer.certain === true, url, official: page.official, quote: quote.trim() }];
  });
}

const sameDate = (a: { from?: string; to?: string }, b: { from?: string; to?: string }) => a.from === b.from && (a.to ?? a.from) === (b.to ?? b.from);
/** "2027-01" and "2027-01-29" agree: one is only more exact. */
const agrees = (a: { from?: string; to?: string }, b: { from?: string; to?: string }) =>
  sameDate(a, b) || Boolean(a.from && b.from && a.from.length !== b.from.length && a.from.slice(0, 7) === b.from.slice(0, 7));
const host = (url: string) => new URL(url).hostname;

/**
 * The date a round should show after its finds, and what other pages say. The organiser's page wins and may move any
 * date. Another site never replaces an organiser's date; it can fill an unknown one only when the other sites agree,
 * always as expected, and can move a date that came from that same site.
 */
export function decideRoundDate(round: ScheduleRound, finds: DateFind[]): { date?: RoundDate; quote?: string; others: NonNullable<RoundCheck["others"]> } {
  const distinct = (items: DateFind[]) => items.filter((item, index) => items.findIndex(other => sameDate(other, item)) === index);
  const official = finds.filter(find => find.official);
  const elsewhere = finds.filter(find => !find.official);
  // An exact day beats a bare month on the same side.
  const exact = (items: DateFind[]) => items.some(item => item.from.length === 10) ? items.filter(item => item.from.length === 10) : items;
  const organiserDate = distinct(exact(official));
  let pick: DateFind | undefined;
  if (organiserDate.length === 1) {
    const [find] = organiserDate;
    const lessExact = find.from.length === 7 && round.from?.length === 10 && agrees(find, round) && round.source.official;
    if (!lessExact) pick = find;
  } else if (!official.length && !(round.from && round.source.official)) {
    const others = distinct(exact(elsewhere));
    if (!round.from) { if (others.length === 1) pick = others[0]; }
    else {
      const own = distinct(exact(elsewhere.filter(find => host(find.url) === host(round.source.url))));
      if (own.length === 1) pick = own[0];
    }
  }
  const status = (find: DateFind): RoundDateStatus => find.official && find.certain && find.from.length === 10 ? "announced" : "expected";
  let date: RoundDate | undefined;
  if (pick) {
    const same = sameDate(pick, round);
    // The same date changes the round only when the organiser's page now confirms it.
    if (!same || (pick.official && (!round.source.official || (round.status === "expected" && status(pick) === "announced"))))
      date = { from: pick.from, ...(pick.to ? { to: pick.to } : {}), status: status(pick), source: { url: pick.url, official: pick.official } };
  }
  const shown = date ?? round;
  return {
    ...(date && pick ? { date, quote: pick.quote } : {}),
    others: distinct(finds).filter(find => shown.from ? !agrees(find, shown) : true).map(({ from, to, url }) => ({ from, ...(to ? { to } : {}), url })),
  };
}

/**
 * The saved schedule with the dates checks have found since it was looked up. A note about the saved date is dropped
 * with the date it explains.
 */
export function withFoundDates(schedules: ContestSchedule[], checks: RoundChecks, checkedOn: string): ContestSchedule[] {
  return schedules.map(schedule => ({ ...schedule, rounds: schedule.rounds.map(round => {
    const found = checks[roundKey(schedule.contest, round.id)]?.date;
    if (!found || vietnamToday(new Date(found.foundAt)) < checkedOn) return round;
    const { note: _note, from: _from, to: _to, ...rest } = round;
    return { ...rest, from: found.from, ...(found.to ? { to: found.to } : {}), status: found.status, source: found.source };
  }) }));
}

/**
 * The round a contest has next, also when its date is not set: then the first round without one. When other sites
 * name dates for that round but disagree, it gets the months those dates span, as expected.
 */
export function upcomingRound(schedule: ContestSchedule, checks: RoundChecks, today: string): ScheduleRound | undefined {
  const dated = nextRound(schedule, today);
  if (dated) return dated;
  const round = schedule.rounds.find(item => !item.from);
  if (!round) return undefined;
  const others = (checks[roundKey(schedule.contest, round.id)]?.others ?? []).filter(other => (other.to ?? other.from).slice(0, 7) >= today.slice(0, 7));
  const months = others.flatMap(other => [other.from.slice(0, 7), (other.to ?? other.from).slice(0, 7)]).sort();
  if (!months.length) return round;
  const [from, to] = [months[0], months[months.length - 1]];
  return { ...round, from, ...(to !== from ? { to } : {}), status: "expected" };
}

/** The rounds still worth checking, contest by contest: unknown, expected and upcoming ones. */
export const roundsToCheck = (schedules: ContestSchedule[], today: string): ContestSchedule[] =>
  schedules.filter(schedule => schedule.watch?.length).map(schedule => ({ ...schedule, rounds: schedule.rounds.filter(round => !isPastRound(round, today)) }))
    .filter(schedule => schedule.rounds.length);

/** The schedule as the page shows it. */
export interface ContestScheduleSnapshot {
  schedules: ContestSchedule[];
  checks: RoundChecks;
  /** Newest first. */
  changes: ScheduleChange[];
  lastRunAt?: string;
  /** The check now queued or running. */
  runningJobId?: string;
}
