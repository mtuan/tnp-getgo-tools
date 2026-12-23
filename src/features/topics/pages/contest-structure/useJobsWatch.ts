import { useEffect, useState } from "react";

const active = new Set(["queued", "running", "paused"]);

/**
 * Background jobs started from a page, watched until each one ends; `onDone` runs once they have all ended (to read
 * the page again). Returns the function that adds jobs to watch.
 */
export function useJobsWatch(onDone: () => void): (jobIds: string[]) => void {
  const [watched, setWatched] = useState<string[]>([]);
  useEffect(() => {
    if (!watched.length) return;
    const timer = window.setInterval(() => void window.getgo.getBackgroundJobs().then(({ jobs }) => {
      const running = watched.filter(id => jobs.some(job => job.id === id && active.has(job.status)));
      if (running.length === watched.length) return;
      setWatched(running);
      if (!running.length) onDone();
    }).catch(() => undefined), 2500);
    return () => window.clearInterval(timer);
  }, [watched, onDone]);
  return jobIds => setWatched(current => [...new Set([...current, ...jobIds])]);
}
