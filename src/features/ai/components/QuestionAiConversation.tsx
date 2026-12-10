import { useEffect, useRef, useState, type ClipboardEventHandler, type ReactNode } from "react";
import { ArrowUp, Square } from "lucide-react";
import type { ConversationCommand } from "../domain/conversation-commands";
import * as ui from "../../../shared/ui";
import { ConversationCommandSuggestions } from "./ConversationCommandSuggestions";
import { useConversationComposerNavigation } from "./useConversationComposerNavigation";
import { AiProviderPicker } from "./AiProviderPicker";
export { AiProviderFailureNotice, AiProviderInUse, AiReplyText } from "./AiProviderStatus";

type ConversationCommandOption = Pick<ConversationCommand, "name" | "description">;

function processingTimeLabel(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  const seconds = Math.floor(durationMs / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function QuestionAiProcessingTime({ startedAt, durationMs, running = false, inline = false }: {
  startedAt?: string;
  durationMs?: number;
  running?: boolean;
  inline?: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running || !startedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [running, startedAt]);
  const started = startedAt ? Date.parse(startedAt) : NaN;
  const displayed = durationMs ?? (running && Number.isFinite(started) ? Math.max(0, now - started) : undefined);
  if (displayed === undefined) return null;
  const time = <time dateTime={`PT${displayed / 1000}S`}>{processingTimeLabel(displayed)}</time>;
  if (inline) return time;
  return <div className="question-ai-progress">
    {time}
  </div>;
}

export function QuestionAiConversation({
  locale,
  messages,
  commands,
  value,
  history,
  busy,
  canSubmit,
  disabled = false,
  stopDisabled = false,
  placeholder,
  submitLabel,
  stopLabel,
  logLabel,
  scrollKey,
  attachments,
  withinForm = false,
  autoFocus = true,
  onChange,
  onSubmit,
  onStop,
  onPaste,
}: {
  locale: "en" | "vi";
  messages: ReactNode;
  commands: readonly ConversationCommandOption[];
  value: string;
  history: readonly string[];
  busy: boolean;
  canSubmit: boolean;
  disabled?: boolean;
  stopDisabled?: boolean;
  placeholder: string;
  submitLabel: string;
  stopLabel: string;
  logLabel: string;
  scrollKey: unknown;
  attachments?: ReactNode;
  withinForm?: boolean;
  autoFocus?: boolean;
  onChange(value: string): void;
  onSubmit(): void;
  onStop(): void;
  onPaste?: ClipboardEventHandler<HTMLFormElement | HTMLDivElement>;
}) {
  const [commandsDismissed, setCommandsDismissed] = useState(false);
  const composer = useRef<HTMLFormElement | HTMLDivElement | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const suggestedCommands = !busy && !commandsDismissed && /^\/[^\s]*$/.test(value)
    ? commands.filter(command => command.name.startsWith(value))
    : [];
  const navigation = useConversationComposerNavigation({
    value,
    history,
    commandCount: suggestedCommands.length,
    onValueChange: onChange,
  });
  const insertCommand = (name: string) => {
    onChange(`${name} `);
    window.requestAnimationFrame(() => {
      const input = composer.current?.querySelector("textarea");
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [scrollKey]);
  const FormElement = withinForm ? "div" : "form";
  return <>
    <ui.PanelBody className="dynamic-code-ai-log" role="log" aria-live="polite" aria-label={logLabel}>
      <div className="question-ai-messages">
        {messages}
        <div ref={end} />
      </div>
    </ui.PanelBody>
    <ui.PanelBody className="dynamic-code-ai-composer">
      <FormElement ref={(node: HTMLFormElement | HTMLDivElement | null) => { composer.current = node; }} className="question-ai-composer" onKeyDown={event => {
        if (!busy && event.target instanceof HTMLTextAreaElement && suggestedCommands.length) {
          if (event.key === "Escape") {
            event.preventDefault();
            setCommandsDismissed(true);
            return;
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            navigation.selectAdjacentCommand(event.key === "ArrowDown" ? 1 : -1);
            return;
          }
          if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)) {
            event.preventDefault();
            insertCommand(suggestedCommands[navigation.selectedCommandIndex]?.name ?? suggestedCommands[0].name);
            return;
          }
        }
        if (event.target instanceof HTMLTextAreaElement && (event.key === "ArrowUp" || event.key === "ArrowDown")
          && navigation.navigateHistory(event.key === "ArrowUp" ? -1 : 1, event.target)) {
          event.preventDefault();
          return;
        }
        if (event.target instanceof HTMLTextAreaElement && event.key === "Enter"
          && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (canSubmit && !busy && !disabled) onSubmit();
        }
      }} onSubmit={event => {
        event.preventDefault();
        if (canSubmit && !busy && !disabled) onSubmit();
      }} onPaste={onPaste}>
        <ConversationCommandSuggestions commands={suggestedCommands} locale={locale}
          selectedIndex={navigation.selectedCommandIndex} onSelect={insertCommand} />
        {attachments}
        <ui.Form fields={[{ name: "instructions", type: "textarea", placeholder, maxLines: 6 }]}
          values={{ instructions: value }} autoFocus={autoFocus} onChange={(_name, next) => {
            setCommandsDismissed(false);
            navigation.resetHistory();
            onChange(String(next ?? ""));
          }} />
        <AiProviderPicker locale={locale} />
        <ui.Button variant="icon" type={busy || withinForm ? "button" : "submit"}
          aria-label={busy ? stopLabel : submitLabel}
          title={busy ? stopLabel : submitLabel}
          icon={busy ? <Square size={20} /> : <ArrowUp size={20} />}
          disabled={busy ? stopDisabled : disabled || !canSubmit}
          onClick={busy ? onStop : withinForm ? onSubmit : undefined} />
      </FormElement>
    </ui.PanelBody>
  </>;
}
