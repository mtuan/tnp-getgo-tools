import { useCallback, useEffect, useState } from "react";
import { Check, LogIn, Sparkles } from "lucide-react";
import {
  aiCliProviderIds,
  aiCliProviderLabels,
  isAiCliProviderPreference,
  type AiCliProviderId,
  type AiCliProviderPreference,
  type AiProviderStatus,
} from "../../../shared/domain/ai-cli-provider";
import * as ui from "../../../shared/ui";
import { AiProviderLogo, ClaudeCodeLogo, CodexLogo } from "./AiProviderLogo";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

type Locale = "en" | "vi";
type Statuses = Partial<Record<AiCliProviderId, AiProviderStatus>>;

const logos = { codex: CodexLogo, "claude-code": ClaudeCodeLogo };

/**
 * Chooses Auto, Codex or Claude Code beside the AI chat composer, showing each provider's live status.
 * The choice is the same preference as Settings > AI provider, so it applies to every AI job.
 */
export function AiProviderPicker({ locale, disabled = false }: { locale: Locale; disabled?: boolean }) {
  const copy = (locale === "vi" ? vi : en).aiProvider;
  const toast = ui.useToast();
  const [preference, setPreference] = useState<AiCliProviderPreference>("auto");
  const [statuses, setStatuses] = useState<Statuses | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  // Keeps the last statuses on screen while a refresh runs, so the menu never flashes back to "Checking".
  const refresh = useCallback(() => {
    void window.getgo.getAiProviderStatuses().then(next => {
      setStatuses(next);
      setStatusFailed(false);
    }).catch(cause => {
      console.error("[GetGo Tools][AI providers] Could not check provider status", cause);
      setStatusFailed(true);
    });
  }, []);
  // Re-read the shared preference too, since the header gear menu and Settings can change it.
  const syncPreference = useCallback(() => {
    void window.getgo.getSettings().then(settings => {
      if (isAiCliProviderPreference(settings.aiCliProvider)) setPreference(settings.aiCliProvider);
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    syncPreference();
    refresh();
  }, [refresh, syncPreference]);
  const resetTime = (status: AiProviderStatus) => status.resetsAtMs
    ? new Date(status.resetsAtMs).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", { hour: "numeric", minute: "2-digit" })
    : status.resetsAt;
  const stateText = (status?: AiProviderStatus) => !status ? statusFailed ? copy.statusUnknown : copy.checking
    : status.state === "ready" ? copy.stateReady
    : status.state === "signed-out" ? copy.stateSignedOut
    : status.state === "usage-limit" ? resetTime(status) ? copy.stateUsageLimitResets.replace("{time}", resetTime(status)!) : copy.stateUsageLimit
    : status.state === "not-installed" ? copy.stateNotInstalled
    : status.state === "unknown" ? copy.statusUnknown : copy.stateUnavailable;
  const label = (value: AiCliProviderPreference) => value === "auto" ? copy.auto : aiCliProviderLabels[value];
  async function choose(value: AiCliProviderPreference) {
    if (value === preference) return;
    const previous = preference;
    setPreference(value);
    try {
      await window.getgo.setAiCliProvider(value);
      toast.show({ title: copy.providerChanged.replace("{provider}", label(value)) });
    } catch (cause) {
      setPreference(previous);
      toast.show({ title: (locale === "vi" ? vi : en).startupEnvironment.aiProviderUpdateFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    }
  }
  async function signIn(provider: AiCliProviderId) {
    try {
      await window.getgo.signInAiProvider(provider);
      toast.show({ title: copy.signInOpened, description: copy.signInOpenedDescription });
    } catch (cause) {
      toast.show({ title: copy.signInFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    }
  }
  const signedOut = aiCliProviderIds.filter(provider => statuses?.[provider]?.state === "signed-out");
  const items: ui.ActionMenuItem[] = [
    { id: "label", type: "label", label: copy.pickerLabel },
    { id: "auto", label: copy.auto, description: copy.autoDescription, icon: Sparkles,
      trailingIcon: preference === "auto" ? Check : undefined, onSelect: () => void choose("auto") },
    ...aiCliProviderIds.map(provider => ({
      id: provider,
      label: aiCliProviderLabels[provider],
      description: stateText(statuses?.[provider]),
      icon: logos[provider],
      trailingIcon: preference === provider ? Check : undefined,
      onSelect: () => void choose(provider),
    })),
    ...(signedOut.length ? [{ id: "sign-in-separator", type: "separator" as const }] : []),
    ...signedOut.map(provider => ({
      id: `sign-in-${provider}`, icon: LogIn,
      label: copy.signIn.replace("{provider}", aiCliProviderLabels[provider]),
      onSelect: () => void signIn(provider),
    })),
  ];
  // An icon button like the send button beside it: "A" for Auto, otherwise the chosen provider's logo.
  return <ui.ActionMenu label={`${copy.pickerLabel}: ${label(preference)}`} items={items} disabled={disabled} iconButton
    buttonClassName="question-ai-provider-picker" menuClassName="question-ai-provider-menu" onOpen={() => { syncPreference(); refresh(); }}
    triggerIcon={preference === "auto" ? <span className="ai-provider-auto-mark" aria-hidden="true">A</span> : <AiProviderLogo provider={preference} />} />;
}
