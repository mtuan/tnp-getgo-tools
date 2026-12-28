import { useState } from "react";
import { CloudOff } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

/** A question card's header action, beside the review tick: leaves the question out of the Content V3 sync, or includes
    it again. Its review stays as it is. The card dims while its question is ignored (see styles.css). */
export function QuestionSyncButton({ locale, ignored, disabled = false, onToggle }: {
  locale: AppSettings["locale"];
  ignored: boolean;
  disabled?: boolean;
  onToggle(ignored: boolean): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const toast = ui.useToast();
  const [saving, setSaving] = useState(false);
  const toggle = async () => {
    setSaving(true);
    try {
      await onToggle(!ignored);
    } catch (cause) {
      toast.show({ title: copy.syncIgnoreFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    } finally {
      setSaving(false);
    }
  };
  const label = ignored ? copy.includeWhenSyncing : copy.ignoreWhenSyncing;
  return <ui.ActionMenuAction color="primary" className={`quiz-sync-ignore${ignored ? " is-ignored" : ""}`} label={label}
    attention={ignored} pressed={ignored} icon={<CloudOff size={16} />} loading={saving} disabled={disabled || saving} onSelect={() => void toggle()} />;
}
