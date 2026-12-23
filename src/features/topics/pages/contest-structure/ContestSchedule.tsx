import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { isInMonth, isPastRound, nextRound, scheduleMonths, scheduleRows, vietnamToday, type ContestSchedule as Schedule, type ScheduleRound } from "../../domain/contest-schedule";
import { contestScheduleCheckedOn } from "../../domain/contest-schedule-data";
import { roundKey, type ContestScheduleSnapshot, type ScheduleChange } from "../../domain/contest-schedule-updates";
import { errorText, fill } from "../quiz-manager/contest-coverage-copy";

/** A day ("2027-03-21") or month ("2027-04") in the interface language, as a calendar date with no time zone shift. */
const formatDate = (value: string, language: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).format(new Date(value.length === 7 ? `${value}-01` : value));

type Dated = Pick<ScheduleRound, "from" | "to">;

function longDate(round: Dated, language: string): string {
  if (!round.from) return "";
  if (round.from.length === 7) return formatDate(round.from, language, { month: "long", year: "numeric" });
  const day = (value: string) => formatDate(value, language, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
  return round.to ? `${day(round.from)} – ${day(round.to)}` : day(round.from);
}

/** What a round's mark shows in its month's column: "21", "10–11", "25/8–27/10". */
function shortDate(round: ScheduleRound, unknownDay: string): string {
  const { from, to } = round;
  if (!from || from.length === 7) return unknownDay;
  const day = (value: string) => String(Number(value.slice(8)));
  if (!to) return day(from);
  const withMonth = (value: string) => `${day(value)}/${Number(value.slice(5, 7))}`;
  return from.slice(0, 7) === to.slice(0, 7) ? `${day(from)}–${day(to)}` : `${withMonth(from)}–${withMonth(to)}`;
}

/** Changes shown above the table; the job history has the rest. */
const shownChanges = 5;

/** The contests' rounds in Vietnam over the season: a row per contest, a column per month. */
export function ContestSchedule({ locale, schedule: { schedules, checks, changes, lastRunAt }, contests, onOpenContest }: {
  locale: AppSettings["locale"];
  schedule: ContestScheduleSnapshot;
  /** The contests of the Contests page, once loaded: each has a row, and can be opened. */
  contests: string[];
  onOpenContest(folder: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).contestStructure.schedule;
  const language = locale === "vi" ? "vi" : "en-GB";
  const lang = locale === "vi" ? "vi" : "en";
  const toast = ui.useToast();
  const [view, setView] = useState("upcoming");
  const today = vietnamToday();
  const rows = useMemo(() => scheduleRows(schedules, contests, today), [schedules, contests, today]);
  const months = useMemo(() => scheduleMonths(schedules, view === "upcoming" ? today : undefined), [schedules, view, today]);
  const folders = new Map(contests.map(folder => [folder.toUpperCase(), folder]));

  const openSource = (url: string) => void window.getgo.openExternal(url)
    .catch(cause => toast.show({ title: copy.openFailed, description: errorText(cause), variant: "error" }));

  /** A moment in local time: "23 Dec 2026, 08:15". */
  const moment = (value: string) => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  const changeText = (change: ScheduleChange) => {
    const status = change.after.status ? ` (${copy[change.after.status].toLowerCase()})` : "";
    return fill(copy.changedTo, { before: longDate(change.before, language) || copy.unknown, after: `${longDate(change.after, language)}${status}` });
  };

  const details = (schedule: Schedule, round: ScheduleRound) => {
    const check = checks[roundKey(schedule.contest, round.id)];
    const change = changes.find(item => item.contest === schedule.contest && item.roundId === round.id);
    const formats = { online: copy.online, "in-person": copy.inPerson, either: copy.either };
    const facts: Array<[string, string | undefined]> = [
      [copy.date, longDate(round, language) || copy.unknown],
      [copy.registerBy, round.registerBy && formatDate(round.registerBy, language, { day: "numeric", month: "long", year: "numeric" })],
      [copy.format, round.format && formats[round.format]],
      [copy.place, round.place?.[lang]],
      [copy.organiser, schedule.organiser],
      [copy.lastChecked, check?.checkedAt ? moment(check.checkedAt) : formatDate(contestScheduleCheckedOn, language, { day: "numeric", month: "long", year: "numeric" })],
    ];
    return <div className="contest-schedule-details">
      <header><strong>{schedule.contest} · {round.name[lang]}</strong>
        {round.status && <ui.StatusBadge tone={round.status === "announced" ? "success" : "warning"}>{copy[round.status]}</ui.StatusBadge>}</header>
      <dl>{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {round.note && <p>{round.note[lang]}</p>}
      {change && <p>{fill(copy.changedOn, { date: moment(change.at) })} {changeText(change)}</p>}
      {check?.others?.length ? <div className="contest-schedule-others"><span>{copy.othersSay}</span>
        {check.others.map(other => <ui.Button key={`${other.url} ${other.from}`} variant="text" icon={<ExternalLink size={13} />} title={other.url} onClick={() => openSource(other.url)}>
          {longDate(other, language)} · {new URL(other.url).hostname.replace(/^www\./, "")}</ui.Button>)}</div> : null}
      <ui.Button variant="outline" color="neutral" icon={<ExternalLink size={14} />} title={round.source.url} onClick={() => openSource(round.source.url)}>
        {round.source.official ? copy.officialSource : copy.otherSource}</ui.Button>
    </div>;
  };
  const mark = (schedule: Schedule, round: ScheduleRound) => {
    const state = isPastRound(round, today) ? "past" : round.status;
    const label = [schedule.contest, round.name[lang], longDate(round, language) || copy.unknown, state && copy[state]].filter(Boolean).join(", ");
    return <ui.Popover key={round.id} label={label} width={320} trigger={props =>
      <ui.Button {...props} variant="outline" color="neutral" className={`contest-schedule-round is-${state ?? "undated"}`} title={label} aria-label={label}>
        {round.from && <strong>{shortDate(round, copy.monthOnly)}</strong>}<span>{round.name[lang]}</span>
      </ui.Button>}>{details(schedule, round)}</ui.Popover>;
  };
  const marks = (schedule: Schedule, shown: (round: ScheduleRound) => boolean) =>
    <div className="contest-schedule-cell">{schedule.rounds.filter(shown).map(round => mark(schedule, round))}</div>;
  const contestCell = (schedule: Schedule) => {
    const next = nextRound(schedule, today);
    const folder = folders.get(schedule.contest);
    return <div className="contest-schedule-contest">
      {folder ? <ui.Button variant="text" title={fill(copy.openContest, { contest: folder })} onClick={() => onOpenContest(folder)}>{schedule.contest}</ui.Button>
        : <strong>{schedule.contest}</strong>}
      <span>{next ? fill(copy.nextRound, { round: next.name[lang], date: formatDate(next.from!, language,
        next.from!.length === 7 ? { month: "short", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" }) }) : copy.noNext}</span>
    </div>;
  };

  return <div className="contest-schedule">
    <div className="contest-schedule-bar">
      <p className="contest-coverage-hint">{copy.description}</p>
      <ui.SegmentedControl ariaLabel={copy.showLabel} value={view} onValueChange={setView}
        options={[{ value: "upcoming", label: copy.upcoming }, { value: "season", label: copy.season }]} />
    </div>
    {changes.length > 0 && <div className="contest-schedule-changes"><strong>{copy.recentChanges}</strong>
      <ul>{changes.slice(0, shownChanges).map(change => <li key={`${change.at} ${change.contest} ${change.roundId}`}>
        <span>{formatDate(vietnamToday(new Date(change.at)), language, { day: "numeric", month: "short" })}</span>{" "}
        <b>{change.contest} · {schedules.find(item => item.contest === change.contest)?.rounds.find(round => round.id === change.roundId)?.name[lang] ?? change.roundId}</b>{" "}
        {changeText(change)}</li>)}</ul></div>}
    <ui.DataTable<Schedule> rows={rows} rowKey={row => row.contest} ariaLabel={copy.tableLabel} horizontalScroll columns={[
      { key: "contest", title: (locale === "vi" ? vi : en).contestStructure.contest, width: 220, className: "contest-schedule-name", render: contestCell },
      ...months.map(month => ({
        key: month, width: 128, className: month === today.slice(0, 7) ? "contest-schedule-now" : undefined,
        title: formatDate(month, language, { month: "short", year: "numeric" }),
        render: (row: Schedule) => marks(row, round => isInMonth(round, month)),
      })),
      { key: "undated", title: copy.undated, width: 140, render: row => marks(row, round => !round.from) },
    ]} />
    <div className="contest-coverage-legend">
      {(["announced", "expected", "past"] as const).map(state =>
        <span key={state}><i className={`contest-schedule-key is-${state}`} aria-hidden="true" />{copy[state]}</span>)}
      <span>{lastRunAt ? fill(copy.lastRun, { date: moment(lastRunAt) }) : fill(copy.checkedOn, { date: formatDate(contestScheduleCheckedOn, language, { day: "numeric", month: "long", year: "numeric" }) })}</span>
    </div>
  </div>;
}
