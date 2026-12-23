import assert from "node:assert/strict";
import test from "node:test";
import { isInMonth, isPastRound, nextRound, roundEnd, roundSortValue, scheduleMonths, scheduleRows, vietnamToday, type ContestSchedule, type ScheduleRound } from "../src/features/topics/domain/contest-schedule.js";
import { contestSchedules } from "../src/features/topics/domain/contest-schedule-data.js";
import { assertAllowedExternalUrl } from "../src/features/topics/main/external-url-policy.js";
import { compareSortValues } from "../src/shared/ui/data-table-sort.js";
import { contestsTab } from "../src/features/topics/domain/contest-routes.js";

const round = (id: string, from?: string, to?: string): ScheduleRound =>
  ({ id, name: { en: id, vi: id }, ...(from ? { from } : {}), ...(to ? { to } : {}), source: { url: "https://example.com", official: true } });
const contest = (name: string, ...rounds: ScheduleRound[]): ContestSchedule => ({ contest: name, rounds });

test("a round is over after its last day; one with only a month lasts the whole month", () => {
  assert.equal(isPastRound(round("a", "2026-12-20"), "2026-12-20"), false);
  assert.equal(isPastRound(round("a", "2026-12-20"), "2026-12-21"), true);
  assert.equal(roundEnd(round("a", "2027-02")), "2027-02-28");
  assert.equal(isPastRound(round("a"), "2026-12-21"), false);
});

test("months run without gaps, and a round over several months is in each", () => {
  const schedules = [contest("A", round("a", "2026-11-20", "2027-01-02"), round("b", "2027-03"))];
  assert.deepEqual(scheduleMonths(schedules), ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
  assert.deepEqual(scheduleMonths(schedules, "2027-02-10"), ["2027-02", "2027-03"]);
  assert.equal(isInMonth(schedules[0].rounds[0], "2026-12"), true);
  assert.equal(isInMonth(schedules[0].rounds[0], "2027-02"), false);
});

test("the contest with the soonest next round comes first; every contest has a row", () => {
  const schedules = [contest("LATE", round("a", "2027-05-01")), contest("OVER", round("a", "2026-01-01")), contest("SOON", round("a", "2026-01-01"), round("b", "2027-01-01"))];
  assert.equal(nextRound(schedules[2], "2026-12-23")?.id, "b");
  assert.deepEqual(scheduleRows(schedules, ["Soon", "Extra"], "2026-12-23").map(row => row.contest), ["SOON", "LATE", "EXTRA", "OVER"]);
});

test("today is the day in Vietnam", () => {
  assert.equal(vietnamToday(new Date("2026-12-22T18:00:00Z")), "2026-12-23");
});

test("the saved schedule is well formed", () => {
  const date = /^20\d\d-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;
  assert.equal(new Set(contestSchedules.map(item => item.contest)).size, contestSchedules.length);
  for (const { contest: name, rounds } of contestSchedules) {
    assert.equal(name, name.toUpperCase());
    assert.equal(new Set(rounds.map(item => item.id)).size, rounds.length, name);
    for (const item of rounds) {
      const where = `${name} ${item.id}`;
      assert.equal(assertAllowedExternalUrl(item.source.url).protocol, "https:", where);
      assert.equal(Boolean(item.from), Boolean(item.status), where);
      if (!item.from) assert.ok(item.note, `${where}: an unknown date is explained`);
      for (const value of [item.from, item.to, item.registerBy]) if (value) assert.match(value, date, where);
      if (item.to) assert.ok(item.from! < item.to, where);
      if (item.registerBy && item.from) assert.ok(item.registerBy < item.from, where);
    }
  }
});

test("the schedule is a tab of the contests list only", () => {
  assert.equal(contestsTab("/v2/topics/contests?tab=schedule"), "schedule");
  assert.equal(contestsTab("/v2/topics/contests"), "contests");
  assert.equal(contestsTab("/v2/topics/contests/IKMC?tab=schedule"), "contests");
});

test("sorting by the next round puts the soonest first, and contests without a date last in both directions", () => {
  const rounds: Record<string, ScheduleRound | undefined> = {
    none: undefined, march: round("a", "2027-03-21"), month: round("b", "2027-03"), april: round("c", "2027-04-01"), undated: round("d") };
  const sorted = (direction: "asc" | "desc") => Object.keys(rounds).sort((left, right) =>
    compareSortValues(roundSortValue(rounds[left]), roundSortValue(rounds[right]), direction, new Intl.Collator("vi")));
  assert.deepEqual(sorted("asc"), ["march", "month", "april", "none", "undated"]);
  assert.deepEqual(sorted("desc"), ["april", "month", "march", "none", "undated"]);
});
