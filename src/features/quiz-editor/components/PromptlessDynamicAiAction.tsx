import { History, Sparkles, Wrench } from "lucide-react";
import type { FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type PromptlessDynamicAiCopy = {
  action: string;
  fixTitle: string;
  fixInstructions: string;
  fixPlaceholder: string;
  fixAction: string;
  regenerateAction: string;
  regenerateHint: string;
  cancel: string;
  lastResult: string;
};

export function PromptlessDynamicAiAction({ locale, commandHeld, instructions,
  onInstructionsChange, onFix, onRegenerate, hasLastResult, onLastResult }: {
  locale: AppSettings["locale"];
  commandHeld: boolean;
  instructions: string;
  onInstructionsChange(value: string): void;
  onFix(): void;
  onRegenerate(): void;
  hasLastResult: boolean;
  onLastResult(): void;
}) {
  const localized = (locale === "vi" ? vi : en).quizCompare;
  const copy: PromptlessDynamicAiCopy = {
    action: localized.aiAction,
    fixTitle: localized.aiFixTitle,
    fixInstructions: localized.aiFixInstructions,
    fixPlaceholder: localized.aiFixPlaceholder,
    fixAction: localized.aiFixAction,
    regenerateAction: localized.aiRegenerateAction,
    regenerateHint: localized.aiRegenerateHint,
    cancel: localized.aiCancel,
    lastResult: localized.lastAiResult,
  };
  return <ui.Popover label={copy.fixTitle} className="dynamic-ai-action-popover" width={380}
    trigger={(props) => <ui.Button {...props} icon={<Sparkles size={15} />} type="button" variant="solid"
      onClick={(event) => {
        if (event.metaKey || commandHeld) onRegenerate();
        else props.onClick();
      }}
    >{commandHeld ? copy.regenerateAction : copy.action}</ui.Button>}
  >{({ close }) => {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      if (!instructions.trim()) return;
      close();
      onFix();
    };
    return <form className="dynamic-ai-action-popover-content" onSubmit={submit}>
      <ui.Form
        fields={[{
          name: "instructions",
          type: "textarea",
          label: copy.fixInstructions,
          placeholder: copy.fixPlaceholder,
          autoCompact: true,
          maxLines: 6,
        }]}
        values={{ instructions }}
        autoFocus
        onChange={(_name, value) => onInstructionsChange(String(value ?? ""))}
      />
      <small>{copy.regenerateHint}</small>
      <div className="dynamic-ai-action-popover-actions">
        {hasLastResult && <ui.Button className="dynamic-ai-last-result" type="button" variant="outline" color="neutral" icon={<History size={15} />} onClick={() => {
          close();
          onLastResult();
        }}>{copy.lastResult}</ui.Button>}
        <ui.Button type="button" variant="outline" color="neutral" onClick={() => close(true)}>{copy.cancel}</ui.Button>
        <ui.Button type="submit" variant="solid" icon={<Wrench size={15} />} disabled={!instructions.trim()}>{copy.fixAction}</ui.Button>
      </div>
    </form>;
  }}</ui.Popover>;
}
