import { useCallback, useEffect, useState } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { contestSchedules } from "../../domain/contest-schedule-data";
import type { ContestScheduleSnapshot } from "../../domain/contest-schedule-updates";
import { errorText } from "../quiz-manager/contest-coverage-copy";
import { useJobsWatch } from "./useJobsWatch";

/** The schedule with what the daily checks found (the saved dates until it is read), read again when a check ends. */
export function useContestSchedule(locale: AppSettings["locale"], shown: boolean) {
  const copy = (locale === "vi" ? vi : en).contestStructure.schedule;
  const toast = ui.useToast();
  const [schedule, setSchedule] = useState<ContestScheduleSnapshot>({ schedules: contestSchedules, checks: {}, changes: [] });
  const [runningJobId, setRunningJobId] = useState<string>();
  const load = useCallback(() => window.getgo.readContestSchedule().then(next => { setSchedule(next); setRunningJobId(next.runningJobId); },
    cause => toast.show({ title: copy.loadFailed, description: errorText(cause), variant: "error" })), [toast, copy]);
  const watchJobs = useJobsWatch(useCallback(() => void load(), [load]));
  useEffect(() => { if (shown) void load(); }, [shown, load]);
  useEffect(() => { if (runningJobId) watchJobs([runningJobId]); }, [runningJobId]); // eslint-disable-line react-hooks/exhaustive-deps
  const check = async () => {
    try {
      setRunningJobId(await window.getgo.checkContestSchedule());
      toast.show({ title: copy.checkStarted, job: true });
    } catch (cause) { toast.show({ title: copy.checkFailed, description: errorText(cause), variant: "error" }); }
  };
  return { schedule, checking: Boolean(runningJobId), check };
}
