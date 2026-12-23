import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { setSlotNotHeld, type ContestMarks, type ContestCoverage, type ContestCoverageConfig, type CoverageCell } from "../../domain/contest-coverage";
import { manualFactsKey, withManualFact } from "../../domain/contest-source-candidates";
import { coverageByGrade, type GradeCell } from "../../domain/contest-grade-cells";
import { roundTitle } from "../../domain/contest-grid";
import type { MatrixColumn } from "../../domain/contest-matrix";
import { coverageCopy, errorText, shortTitles } from "../quiz-manager/contest-coverage-copy";
import { ContestDetail } from "./ContestDetail";
import { useJobsWatch } from "./useJobsWatch";

/** `started`: it has its folder of quizzes; a contest only the source files name has not. */
export type Contest = { folder: string; coverage: ContestCoverage; started: boolean };

/** "IKLC PreEcolier" → "PreEcolier": the contest names its section. */
const levelTitles = (folder: string, coverage: ContestCoverage) =>
  new Map([...shortTitles(coverage.levels)].map(([id, title]) => [id, title.replace(new RegExp(`^${folder}\\s+`, "i"), "")]));

/**
 * Every contest's coverage, and what changes it (held slots, settings, duplicate marks, checked pairs), for the
 * Contests page and a content folder's Coverage tab: one table, one set of marks. `detail` draws a contest's table.
 */
export function useContestCoverage(locale: AppSettings["locale"], onNavigate: (route: string) => void) {
  const copy = (locale === "vi" ? vi : en).contestStructure;
  const coverage = coverageCopy(locale);
  const toast = ui.useToast();
  const [contests, setContests] = useState<Contest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Columns stop at the grade: a grade's regions (Inter, Euro, Canada) share one cell.
  // Only the latest read is shown: an older one finishing later would put back marks saved since it started.
  const reads = useRef(0);
  const load = useCallback(() => { const read = ++reads.current; return window.getgo.loadAllContestCoverage()
    .then(items => read === reads.current && setContests(items.map(item => ({ ...item, coverage: coverageByGrade(item.coverage) }))
      // Contests under way first, then those not started, each by name.
      .sort((a, b) => Number(b.started) - Number(a.started) || a.folder.localeCompare(b.folder))), cause => setError(errorText(cause))); }, []);
  useEffect(() => { void load(); }, [load]);
  // Papers converted from a cell: once their import jobs end, the table is read again to show the new quizzes.
  const converted = useCallback(() => { void load(); toast.show({ title: copy.matrix.convertDone }); }, [load, toast, copy]);
  const watchJobs = useJobsWatch(converted);
  const titles = useMemo(() => new Map((contests ?? []).map(({ folder, coverage: item }) => [folder, levelTitles(folder, item)])), [contests]);
  const contestOf = (folder: string) => contests?.find(item => item.folder === folder);
  const saveConfig = async (folder: string, config: ContestCoverageConfig) => {
    const next = await window.getgo.saveContestCoverageConfig(folder, config);
    setContests(current => current?.map(item => item.folder === folder ? { ...item, coverage: { ...coverageByGrade(next), duplicates: item.coverage.duplicates, distinct: item.coverage.distinct } } : item) ?? null);
  };
  // Marks a cell's slots as held or not, in one save. A grade's cell is held or not in every region: marking it adds
  // one entry for all regions, and expecting it again also clears its regions' own entries.
  const setHeld = async (folder: string, slots: CoverageCell[], held: boolean) => {
    const contest = contestOf(folder);
    const parts = slots.flatMap(slot => held ? [slot, ...(slot as Partial<GradeCell>).parts ?? []] : [slot]);
    if (contest) await saveConfig(folder, parts.reduce((config, part) => setSlotNotHeld(config, part, !held), contest.coverage.config));
  };
  // Kept with the sources, so a contest with no folder can have marks and stays not started.
  const setMarks = (folder: string, marks: ContestMarks) => {
    reads.current += 1;
    setContests(current => current?.map(item => item.folder === folder ? { ...item, coverage: { ...item.coverage, ...marks } } : item) ?? null);
  };
  const roundName = (item: ContestCoverage, round: string) => roundTitle(item, round, locale === "vi" ? "vi" : "en", coverage.mainRound);
  const detail = ({ folder, coverage: item, started }: Contest, view: { route: string; scope?: (column: MatrixColumn) => boolean }) =>
    <ContestDetail key={folder} folder={folder} route={view.route} coverage={item} started={started} scope={view.scope}
      titles={titles.get(folder) ?? new Map()} copy={copy} coverageCopy={coverage} sourceCopy={(locale === "vi" ? vi : en).sourceSites}
      roundName={round => roundName(item, round)} onNavigate={onNavigate} onSetHeld={(slots, held) => setHeld(folder, slots, held)} onConverting={watchJobs}
      onMark={async (entry, keep) => setMarks(folder, await window.getgo.saveContestDuplicate(folder, entry, keep))}
      onDistinct={async (a, b, distinct) => setMarks(folder, await window.getgo.saveContestDistinct(folder, a, b, distinct))}
      onRegion={async (entry, region, custom) => {
        // Saved where the quiz page and the source site page keep it, then the table is read again.
        if (entry.kind === "quiz") await window.getgo.saveContestQuizRegion(entry.quiz.manifestPath!, region || null);
        else {
          if (custom && region) await window.getgo.addSourceFileValue("region", folder, region);
          await window.getgo.saveSourceFileFacts(manualFactsKey(entry.file), withManualFact(entry.file.manual, "region", region));
        }
        // Read again before going on, so a mark saved next is not undone by this read.
        await load();
      }} />;
  return { contests, error, contestOf, saveConfig, roundName, detail };
}
