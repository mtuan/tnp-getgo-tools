import { readPreference, writePreference } from "../../../shared/ui/preferences.js";

export type DynamicEditorView = "ai" | "code";

const preferenceKey = "dynamic-editor-view:v1";

export function rememberedDynamicEditorView(fallback: DynamicEditorView): DynamicEditorView {
  const stored = readPreference<unknown>(preferenceKey, fallback);
  return stored === "ai" || stored === "code" ? stored : fallback;
}

export function rememberDynamicEditorView(view: DynamicEditorView): void {
  writePreference(preferenceKey, view);
}

const collapsedPreferenceKey = "dynamic-ai-column-collapsed:v1";

/** One choice for every question and quiz. */
export function rememberedAiColumnCollapsed(): boolean {
  return readPreference<unknown>(collapsedPreferenceKey, false) === true;
}

export function rememberAiColumnCollapsed(collapsed: boolean): void {
  writePreference(collapsedPreferenceKey, collapsed);
}
