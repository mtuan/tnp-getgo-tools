import { useState } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import { aiCliProviderLabels, isAiCliProviderPreference } from "../../../shared/domain/ai-cli-provider";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** Settings row for choosing Codex, Claude Code, or automatic selection with fallback. */
export function AiProviderSetting({ settings, onSettingsChange }: {
  settings: AppSettings;
  onSettingsChange(settings: AppSettings): void;
}) {
  const copy = (settings.locale === "vi" ? vi : en).startupEnvironment;
  const toast = ui.useToast();
  const [saving, setSaving] = useState(false);
  const options = [
    { value: "auto", label: copy.aiProviderAuto },
    { value: "codex", label: aiCliProviderLabels.codex },
    { value: "claude-code", label: aiCliProviderLabels["claude-code"] },
  ];
  async function change(value: string) {
    if (!isAiCliProviderPreference(value) || value === settings.aiCliProvider) return;
    setSaving(true);
    try {
      onSettingsChange(await window.getgo.setAiCliProvider(value));
      toast.show({ title: copy.aiProviderUpdated, description: options.find(option => option.value === value)?.label });
    } catch (cause) {
      toast.show({ title: copy.aiProviderUpdateFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    } finally {
      setSaving(false);
    }
  }
  return <>
    <label>{copy.aiProviderLabel}<span>{copy.aiProviderDescription}</span></label>
    <ui.SegmentedControl value={settings.aiCliProvider ?? "auto"} options={options} disabled={saving} ariaLabel={copy.aiProviderLabel} onValueChange={value => void change(value)} />
  </>;
}
