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
