import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { announcementLinks, datedExcerpt, pageText } from "../src/features/topics/domain/contest-schedule-page.js";
import type { ContestSchedule, ScheduleRound } from "../src/features/topics/domain/contest-schedule.js";
import { upcomingRound, decideRoundDate, namesDate, roundsToCheck, verifiedFinds, withFoundDates, type DateFind } from "../src/features/topics/domain/contest-schedule-updates.js";
import { ContestScheduleJobManager } from "../src/features/topics/main/contest-schedule-jobs.js";
import { ContestScheduleRepository } from "../src/features/topics/repository/contest-schedule-repository.js";

const today = "2026-12-23";
const organiser = "https://itmc.vn/a", other = "https://codemath.vn/a", third = "https://mathx.vn/a";
const round = (extra: Partial<ScheduleRound> = {}): ScheduleRound => ({ id: "final", name: { en: "Final", vi: "Final" }, source: { url: organiser, official: true }, ...extra });
const find = (url: string, from: string, extra: Partial<DateFind> = {}): DateFind =>
  ({ contest: "ITMC", roundId: "final", from, certain: true, url, official: url === organiser, quote: from, ...extra });

test("a quote names its date in the ways the pages write it, year included", () => {
  for (const text of ["Thi ngày 21/03/2027", "Chủ nhật, 21-3-2027", "ngày 21 tháng 3 năm 2027", "21 March 2027", "March 21, 2027", "2027-03-21", "20–21/3/2027"])
    assert.equal(namesDate(text, "2027-03-21"), true, text);
  for (const text of ["Thi ngày 21/03", "21/03/2026", "12/03/2027", "21/13/2027", "121/3/2027", "tháng 3/2027"]) assert.equal(namesDate(text, "2027-03-21"), false, text);
  assert.equal(namesDate("10–11/10/2027", "2027-10-10"), true);
  assert.equal(namesDate("dự kiến tháng 1/2027", "2027-01"), true);
  assert.equal(namesDate("Tháng 01 năm 2027", "2027-01"), true);
  assert.equal(namesDate("tháng 11/2027", "2027-01"), false);
});

test("only a date quoted from the page itself, for an asked round and still to come, is a find", () => {
  const asked: ContestSchedule[] = [{ contest: "ITMC", rounds: [round()] }];
  const pages = [{ contest: "ITMC", url: organiser, official: true, text: "Vòng quốc tế\nNgày thi:   02/03/2027\nNăm trước: 14/12/2025" }];
  const answer = { contest: "ITMC", roundId: "final", from: "2027-03-02", to: null, certain: true, url: organiser, quote: "Ngày thi: 02/03/2027" };
  assert.equal(verifiedFinds([answer], asked, pages, today).length, 1);
  for (const wrong of [{ quote: "Ngày thi: 03/03/2027", from: "2027-03-03" }, { from: "2027-03-03" }, { roundId: "x" }, { url: other }, { from: "2025-12-14", quote: "Năm trước: 14/12/2025" }, { to: "2027-03-04" }])
    assert.deepEqual(verifiedFinds([{ ...answer, ...wrong }], asked, pages, today), [], JSON.stringify(wrong));
  assert.deepEqual(verifiedFinds("no", asked, pages, today), []);
});

test("the organiser's page sets and moves dates; month only or tentative stays expected", () => {
  assert.deepEqual(decideRoundDate(round(), [find(organiser, "2027-03-02")]).date, { from: "2027-03-02", status: "announced", source: { url: organiser, official: true } });
  const moved = decideRoundDate(round({ from: "2027-03-02", status: "announced" }), [find(organiser, "2027-03-09"), find(other, "2027-03-02")]);
  assert.equal(moved.date?.from, "2027-03-09");
  assert.deepEqual(moved.others.map(item => item.from), ["2027-03-02"]);
  assert.equal(decideRoundDate(round(), [find(organiser, "2027-03-02", { certain: false })]).date?.status, "expected");
  assert.equal(decideRoundDate(round(), [find(organiser, "2027-03")]).date?.status, "expected");
  assert.equal(decideRoundDate(round({ from: "2027-03-02", status: "announced" }), [find(organiser, "2027-03")]).date, undefined);
  assert.equal(decideRoundDate(round({ from: "2027-03-02", status: "expected" }), [find(organiser, "2027-03-02")]).date?.status, "announced");
});

test("another site never replaces an organiser's date, and fills an unknown one only when the sites agree", () => {
  const kept = decideRoundDate(round({ from: "2027-03-02", status: "announced" }), [find(other, "2027-03-09")]);
  assert.equal(kept.date, undefined);
  assert.deepEqual(kept.others, [{ from: "2027-03-09", url: other }]);
  assert.equal(decideRoundDate(round({ from: "2027-01", status: "expected" }), [find(other, "2027-01-09")]).date, undefined);
  assert.equal(decideRoundDate(round(), [find(other, "2027-03-02"), find(third, "2027-03-02")]).date?.status, "expected");
  const split = decideRoundDate(round(), [find(other, "2027-03-02"), find(third, "2027-02-20", { to: "2027-02-24" })]);
  assert.equal(split.date, undefined);
  assert.equal(split.others.length, 2);
  const unofficial = round({ from: "2027-03-28", status: "expected", source: { url: third, official: false } });
  assert.equal(decideRoundDate(unofficial, [find(other, "2027-04-04")]).date, undefined);
  assert.equal(decideRoundDate(unofficial, [find(third, "2027-04-04")]).date?.from, "2027-04-04");
});

test("a found date stands in until the saved schedule is looked up again; past rounds are not checked", () => {
  const saved: ContestSchedule[] = [{ contest: "ITMC", watch: [{ url: organiser, official: true }], rounds: [round({ note: { en: "Unknown", vi: "Unknown" } }), round({ id: "old", from: "2026-12-20", status: "announced" })] }];
  const checks = { "ITMC/final": { date: { from: "2027-03-02", status: "announced" as const, source: { url: organiser, official: true }, foundAt: "2026-12-24T01:00:00.000Z", quote: "" } } };
  assert.equal(withFoundDates(saved, checks, "2026-12-23")[0].rounds[0].from, "2027-03-02");
  assert.equal(withFoundDates(saved, checks, "2026-12-23")[0].rounds[0].note, undefined);
  assert.equal(withFoundDates(saved, checks, "2026-12-25")[0].rounds[0].from, undefined);
  assert.deepEqual(roundsToCheck(saved, today)[0].rounds.map(item => item.id), ["final"]);
});

test("a page's dated lines are kept without scripts and countdowns; new announcements are followed", () => {
  const html = "<script>var a='1/1/2027'</script><p>Vòng quốc tế</p><p>Ngày thi 02/03/2027</p><p>Còn 69 ngày nữa</p><p>a</p><p>b</p><p>Liên hệ&nbsp;&#7841;</p>";
  assert.equal(datedExcerpt(pageText(html)), "Vòng quốc tế\nNgày thi 02/03/2027\na");
  const links = `<a href="/2027/01/05/itmc-2027-vong-quoc-te/">ITMC 2027 – Vòng quốc tế</a><a href="/lien-he">ITMC</a><a href="https://x.vn/itmc-2027">ITMC 2027</a>`;
  assert.deepEqual(announcementLinks(links, "https://itmc.vn/", "ITMC", today), ["https://itmc.vn/2027/01/05/itmc-2027-vong-quoc-te/"]);
});

const services = (over: Partial<ConstructorParameters<typeof ContestScheduleJobManager>[2]> = {}) => {
  const calls = { asked: 0 };
  return { calls, isOnline: () => true, readPage: async (_url: string) => "<p>Vòng quốc tế</p><p>02/03/2099</p>",
    ask: (_prompt: string, _schema: Record<string, unknown>) => { calls.asked += 1; return { result: Promise.resolve({ dates: [] }) as Promise<unknown>, cancel: () => undefined }; }, ...over };
};
const manager = (service: ReturnType<typeof services>, directory = mkdtempSync(path.join(tmpdir(), "contest-schedule-"))) =>
  ({ directory, jobs: new ContestScheduleJobManager(directory, new ContestScheduleRepository(path.join(directory, "contest-schedule.json")), service) });
async function ended(jobs: ContestScheduleJobManager) {
  for (let tries = 0; tries < 400; tries += 1) {
    const [job] = await jobs.list();
    if (job && job.finishedAt && !await jobs.repository.isDue()) return job;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error("The check did not end.");
}

test("the daily check runs once a day, a task per contest, and asks the AI nothing when no page changed", async () => {
  const service = services();
  const { jobs, directory } = manager(service);
  await jobs.startIfDue();
  const job = await ended(jobs);
  assert.equal(job.status, "completed");
  assert.equal(job.report?.steps.length, job.total);
  assert.ok(job.report?.steps.every(step => step.status === "completed"));
  assert.ok(service.calls.asked >= 1 && service.calls.asked <= 3);
  const asked = service.calls.asked;
  await jobs.startIfDue();
  assert.equal((await jobs.list()).length, 1);
  const again = manager(service, directory).jobs;
  await again.start();
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((await again.list())[0].status, "completed");
  assert.equal(service.calls.asked, asked);
});

test("a check waits while offline, fails when no page can be read, and can be cancelled", async () => {
  const offline = manager(services({ isOnline: () => false })).jobs;
  await offline.startIfDue();
  assert.deepEqual(await offline.list(), []);
  const failing = manager(services({ readPage: async () => { throw new Error("HTTP 500"); } })).jobs;
  await failing.start();
  const failed = await ended(failing);
  assert.equal(failed.status, "failed");
  assert.equal(failed.retryable, true);
  let release = () => undefined as void;
  const slow = manager(services({ readPage: () => new Promise(resolve => { release = () => resolve("<p>a</p>"); }) })).jobs;
  const { id } = await slow.start();
  assert.equal((await slow.start()).id, id);
  await new Promise(resolve => setTimeout(resolve, 50));
  await slow.cancel(id);
  release();
  const cancelled = await ended(slow);
  assert.equal(cancelled.status, "cancelled");
});

test("a contest without a dated round shows its undated one, with the months other sites name", () => {
  const source = { url: "https://example.com", official: true };
  const past = { id: "national", name: { en: "National", vi: "Quốc gia" }, from: "2026-12-20", status: "announced" as const, source };
  const undated = { id: "international", name: { en: "International", vi: "Quốc tế" }, source };
  const schedule = { contest: "ITMC", rounds: [past, undated] };
  assert.equal(upcomingRound(schedule, {}, "2026-12-20")?.id, "national");
  assert.equal(upcomingRound(schedule, {}, "2026-12-23"), undated);
  const checks = { "ITMC/international": { others: [{ from: "2027-03-02", url: "https://b.vn" }, { from: "2027-02-20", to: "2027-02-24", url: "https://a.vn" }] } };
  assert.deepEqual(upcomingRound(schedule, checks, "2026-12-23"), { ...undated, from: "2027-02", to: "2027-03", status: "expected" });
  assert.equal(upcomingRound(schedule, checks, "2027-04-01"), undated);
  assert.equal(upcomingRound({ contest: "ITMC", rounds: [past] }, checks, "2026-12-23"), undefined);
});
