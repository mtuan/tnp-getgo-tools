import { useEffect } from "react";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import type { QuizDetailTab } from "./shared";

/**
 * Deprecated quiz tabs. The "Mismatches" (origin mismatch) and "Code" (shared code) tabs are hidden
 * from the quiz page. Their components and render branches are kept so they can be restored,
 * but nothing should link to them. Routes that still ask for them (`?tab=mismatches`,
 * `?tab=code`) or a remembered tab fall back to the quiz's default tab, and the route is
 * rewritten as a redirect, so Back still goes to the previous page.
 */
export const deprecatedQuizTabs: ReadonlySet<string> = new Set<QuizDetailTab>(["mismatches", "code"]);

const preferenceKey = "quiz-tab:v3";
// Deprecated hidden tabs ("mismatches", "code") are neither remembered nor restored.
const rememberedTabs = new Set<QuizDetailTab>(["review", "dynamic", "mismatches", "code"]
  .filter(tab => !deprecatedQuizTabs.has(tab)) as QuizDetailTab[]);

export function rememberedQuizTab(): QuizDetailTab | undefined {
  const stored = readPreference<unknown>(preferenceKey, null);
  return typeof stored === "string" && rememberedTabs.has(stored as QuizDetailTab)
    ? stored as QuizDetailTab : undefined;
}

export function useRememberQuizTab(tab: QuizDetailTab, enabled: boolean) {
  useEffect(() => {
    if (enabled && rememberedTabs.has(tab)) writePreference(preferenceKey, tab);
  }, [enabled, tab]);
}
