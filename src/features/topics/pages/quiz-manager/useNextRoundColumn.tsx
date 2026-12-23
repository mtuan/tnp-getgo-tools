import { useEffect, useMemo, useState } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import type * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { formatScheduleDate, roundSortValue, vietnamToday, type ScheduleRound } from "../../domain/contest-schedule";
import { contestSchedules } from "../../domain/contest-schedule-data";
import { upcomingRound, type ContestScheduleSnapshot } from "../../domain/contest-schedule-updates";
import type { V3FolderRow } from "../../domain/v3-folder-rows";

function roundDate({ from, to }: ScheduleRound, language: string): string {
  const options: Intl.DateTimeFormatOptions = { ...(from!.length === 7 ? {} : { day: "numeric" }), month: "short", year: "numeric" };
  if (!to || to === from) return formatScheduleDate(from!, language, options);
  // One year (and month) for both ends when they share it: the column is narrow.
  return new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).formatRange(new Date(from!), new Date(to));
}

/**
 * The contest list's "Next round" column: each contest's next round in Vietnam, from the Contests page's schedule
 * (the saved dates until the checked ones are read). A contest whose next round has no date says so; a dash is for
 * folders that are no contest of the schedule (sites, backups). Folders inside a contest do not get it.
 */
export function useNextRoundColumn(locale: AppSettings["locale"], currentPath: string): ui.DataColumn<V3FolderRow>[] {
  const shown = !currentPath;
  const [{ schedules, checks }, setSchedule] = useState<Pick<ContestScheduleSnapshot, "schedules" | "checks">>({ schedules: contestSchedules, checks: {} });
  useEffect(() => {
    if (!shown) return;
    let active = true;
    void window.getgo.readContestSchedule().then(next => { if (active) setSchedule(next); })
      .catch(() => undefined); // The saved dates stay; the Contests page reports a schedule that cannot be read.
    return () => { active = false; };
  }, [shown]);
  return useMemo(() => {
    if (!shown) return [];
    const lang = locale === "vi" ? "vi" : "en";
    const copy = (lang === "vi" ? vi : en);
    const today = vietnamToday();
    const rounds = new Map(schedules.map(schedule => [schedule.contest, upcomingRound(schedule, checks, today)]));
    const roundOf = (row: V3FolderRow) => rounds.get(row.path.toUpperCase());
    return [{ key: "nextRound", title: copy.contentV3Folders.nextRound, width: 210, sortValue: row => roundSortValue(roundOf(row)),
      render: row => {
        const round = roundOf(row);
        if (!round) return "—";
        return <div className="v3-folder-entry-copy" title={round.note?.[lang]}>
          <strong>{round.from ? roundDate(round, lang === "vi" ? "vi" : "en-GB") : copy.contestStructure.schedule.undated}</strong>
          <span>{round.name[lang]}{round.status === "expected" && ` · ${copy.contestStructure.schedule.expected}`}</span>
        </div>;
      } }];
  }, [shown, locale, schedules, checks]);
}
