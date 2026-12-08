import { useEffect } from "react";
import { readPreference, writePreference } from "../../../../shared/ui/preferences";
import type { QuizDetailTab } from "./shared";

const preferenceKey = "quiz-tab:v3";
const rememberedTabs = new Set<QuizDetailTab>(["questions", "review", "dynamic", "source", "code"]);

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
