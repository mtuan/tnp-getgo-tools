import { useCallback, useRef, useState } from "react";
import type { SourceSiteFile } from "../domain/source-sites";
import { manualFactsKey, withManualFact, type ManualFact, type ManualFileFacts } from "../../topics/domain/contest-source-candidates";

/** Type, contest and grade are one PDF's: set on one of its quizzes, every quiz of it takes them. */
const sharedFacts = new Set<ManualFact>(["kind", "contest", "level"]);

/** A row's picked value of a fact, shown until the site is read again: `<row key>|<fact>` → the dropdown value. */
export type PendingFacts = Readonly<Record<string, string>>;
export const pendingKey = (file: SourceSiteFile, fact: ManualFact) => `${file.key}|${fact}`;

/**
 * Facts picked in the table show at once; their saves run in the background, one after another in the order they
 * were picked, each from the facts the save before it left. The site is read again once the last save is done, so
 * an older save never puts back an older value. A save that fails takes its rows back to what was saved, and says so.
 */
export function useFactSaves({ files, addValue, reload, onFailed }: {
  files: SourceSiteFile[];
  /** A typed-in value, kept for every file's dropdown. */
  addValue(fact: ManualFact, contest: string | undefined, value: string): Promise<unknown>;
  reload(): Promise<void>;
  onFailed(cause: unknown): void;
}) {
  const [pending, setPending] = useState<PendingFacts>({});
  const pendingRef = useRef<PendingFacts>({});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  // The facts each key holds after the saves so far: a pick made before the site is read again (its row still shows
  // the older facts) builds on them.
  const saved = useRef(new Map<string, ManualFileFacts | undefined>());
  const show = (next: PendingFacts) => { pendingRef.current = next; setPending(next); };
  const latest = (key: string, read: ManualFileFacts | undefined) => saved.current.has(key) ? saved.current.get(key) : read;
  const save = async (key: string, facts: ManualFileFacts | null) => {
    saved.current.set(key, await window.getgo.saveSourceFileFacts(key, facts) ?? undefined);
  };

  const setFact = useCallback((file: SourceSiteFile, fact: ManualFact, value: string | null, custom: boolean) => {
    const shared = Boolean(file.pages && file.path && sharedFacts.has(fact));
    const rows = shared ? files.filter(row => row.path === file.path) : [file];
    const keys = rows.map(row => pendingKey(row, fact));
    show({ ...pendingRef.current, ...Object.fromEntries(keys.map(key => [key, value ?? ""])) });
    waiting.current += 1;
    queue.current = queue.current.then(async () => {
      try {
        if (custom && value && fact !== "year") await addValue(fact, fact === "contest" || fact === "kind" ? undefined : file.contest, value);
        if (shared) {
          // Set for the whole PDF; a quiz's own value for that fact gives way. Its year, round and region are its own.
          await save(file.path!, withManualFact(latest(file.path!, file.manualParts?.whole), fact, value));
          const quizzes = new Map(rows.filter(row => row.manualParts?.examKey).map(row => [row.manualParts!.examKey!, row]));
          for (const [key, row] of quizzes) {
            const own = latest(key, row.manualParts!.exam);
            if (own?.[fact] === undefined && !(fact === "kind" && own?.type)) continue;
            await save(key, withManualFact(own, fact, null));
          }
        } else {
          const key = manualFactsKey({ ...(file.path ? { path: file.path } : {}), url: file.url, ...(file.pages ? { pages: file.pages } : {}) });
          // A quiz's own entry holds only its own facts, not those it takes from the whole PDF.
          await save(key, withManualFact(latest(key, file.pages ? file.manualParts?.exam : file.manual), fact, value));
        }
      } catch (cause) {
        // Back to what is saved: the picks of this save are dropped, and the reload below shows the saved values.
        show(Object.fromEntries(Object.entries(pendingRef.current).filter(([key]) => !keys.includes(key))));
        onFailed(cause);
      } finally {
        waiting.current -= 1;
        if (!waiting.current) {
          const shown = pendingRef.current;
          await reload().catch(() => undefined);
          // Picks made while the site was read again stay until the next read.
          show(Object.fromEntries(Object.entries(pendingRef.current).filter(([key, picked]) => shown[key] !== picked)));
        }
      }
    });
  }, [files, addValue, reload, onFailed]);
  return { pending, setFact };
}
