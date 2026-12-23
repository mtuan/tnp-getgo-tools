import { promises as fs } from "node:fs";
import path from "node:path";
import { contestScheduleCheckedOn, contestSchedules } from "../domain/contest-schedule-data.js";
import { vietnamToday } from "../domain/contest-schedule.js";
import { decideRoundDate, roundKey, withFoundDates, type DateFind, type RoundChecks, type ScheduleChange } from "../domain/contest-schedule-updates.js";

/** What the daily checks found, kept in userData: the found dates, what changed, and each page as last read. */
interface Store {
  rounds: RoundChecks;
  changes: ScheduleChange[];
  /** Per contest and page, a hash of the dated text that was compared: an unchanged page needs no AI. */
  pages: Record<string, string>;
  /** Per contest, announcement pages found on its organiser's site; read again on each check. */
  found: Record<string, string[]>;
  lastRunAt?: string;
}
const empty = (): Store => ({ rounds: {}, changes: [], pages: {}, found: {} });
const keptChanges = 50;

export class ContestScheduleRepository {
  private store: Promise<Store> | null = null;
  private writes = Promise.resolve();
  constructor(private readonly filePath: string) {}

  private load(): Promise<Store> {
    this.store ??= fs.readFile(this.filePath, "utf8").then(text => ({ ...empty(), ...JSON.parse(text) as Partial<Store> }), async (cause: NodeJS.ErrnoException) => {
      if (cause.code !== "ENOENT") throw cause;
      return empty();
    }).catch(async () => {
      // A file that cannot be read is kept aside, never overwritten with an empty one.
      await fs.copyFile(this.filePath, `${this.filePath}.unreadable-${Date.now()}`).catch(() => undefined);
      return empty();
    });
    return this.store;
  }
  private async save(store: Store) {
    const contents = JSON.stringify(store, null, 2);
    const write = this.writes.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(temporary, contents, "utf8");
      await fs.rename(temporary, this.filePath);
    });
    this.writes = write.catch(() => undefined);
    await write;
  }

  async read() {
    const { rounds, changes, lastRunAt } = await this.load();
    return structuredClone({ schedules: withFoundDates(contestSchedules, rounds, contestScheduleCheckedOn), checks: rounds, changes, ...(lastRunAt ? { lastRunAt } : {}) });
  }
  /** Whether no check has ended today (in Vietnam). */
  async isDue(now = new Date()) {
    const { lastRunAt } = await this.load();
    return !lastRunAt || vietnamToday(new Date(lastRunAt)) < vietnamToday(now);
  }
  async pageHashes() { return { ...(await this.load()).pages }; }
  async foundPages(contest: string) { return [...(await this.load()).found[contest] ?? []]; }

  /** Saves one contest's check: when it was read, the dates its finds change, and its pages' hashes. Returns the changes. */
  async saveCheck(contest: string, result: { finds: DateFind[]; roundIds: string[]; compared: boolean; pages: Record<string, string>; found: string[] }, at = new Date().toISOString()): Promise<ScheduleChange[]> {
    const store = await this.load();
    const schedule = withFoundDates(contestSchedules, store.rounds, contestScheduleCheckedOn).find(item => item.contest === contest);
    const changes: ScheduleChange[] = [];
    for (const round of schedule?.rounds.filter(item => result.roundIds.includes(item.id)) ?? []) {
      const key = roundKey(contest, round.id);
      const check = store.rounds[key] ??= {};
      check.checkedAt = at;
      if (!result.compared) continue;
      const { date, quote, others } = decideRoundDate(round, result.finds.filter(find => find.roundId === round.id));
      if (others.length) check.others = others; else delete check.others;
      if (!date) continue;
      check.date = { ...date, foundAt: at, quote: quote ?? "" };
      const dated = ({ from, to, status }: typeof date) => ({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(status ? { status } : {}) });
      changes.push({ at, contest, roundId: round.id, before: dated(round), after: dated(date), url: date.source.url });
    }
    Object.assign(store.pages, result.pages);
    store.found[contest] = result.found;
    store.changes = [...changes, ...store.changes].slice(0, keptChanges);
    await this.save(store);
    return changes;
  }
  async finishRun(at = new Date().toISOString()) { const store = await this.load(); store.lastRunAt = at; await this.save(store); }
}
