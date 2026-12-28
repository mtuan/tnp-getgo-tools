import { useEffect, useRef, useState, type ClipboardEventHandler, type MutableRefObject, type ReactNode } from "react";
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
    // Whole seconds are shown, so draw only when the second changes.
    const started = Date.parse(startedAt);
    const tick = () => setNow(started + Math.floor((Date.now() - started) / 1000) * 1000);
    tick();
    const timer = window.setInterval(tick, 250);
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

type ConversationComposerProps = {
  locale: "en" | "vi";
  /** The commands to suggest while this text is typed. */
  commandsFor(value: string): readonly ConversationCommandOption[];
  history: readonly string[];
  busy: boolean;
  canSubmit(value: string): boolean;
  disabled?: boolean;
  stopDisabled?: boolean;
  placeholder: string;
  submitLabel: string;
  stopLabel: string;
  attachments?: ReactNode;
  withinForm?: boolean;
  autoFocus?: boolean;
  /** Keeps the unsent text while the conversation is closed. */
  draft?: MutableRefObject<string>;
  /** Sends the text; `clear` empties the input once the request is accepted. */
  onSubmit(value: string, clear: () => void): void;
  onStop(): void;
  onPaste?: ClipboardEventHandler<HTMLFormElement | HTMLDivElement>;
};

/**
 * The text lives here and nowhere above, so a keystroke draws only this input: not the messages, the question card
 * or the page behind the chat.
 */
function ConversationComposer({
  locale,
  commandsFor,
  history,
  busy,
  canSubmit,
  disabled = false,
  stopDisabled = false,
  placeholder,
  submitLabel,
  stopLabel,
  attachments,
  withinForm = false,
  autoFocus = true,
  draft,
  onSubmit,
  onStop,
  onPaste,
}: ConversationComposerProps) {
  const [value, setValue] = useState(() => draft?.current ?? "");
  const change = (next: string) => {
    if (draft) draft.current = next;
    setValue(next);
  };
  const sendable = !busy && !disabled && canSubmit(value);
  const submit = () => { if (sendable) onSubmit(value, () => change("")); };
  const [commandsDismissed, setCommandsDismissed] = useState(false);
  const composer = useRef<HTMLFormElement | HTMLDivElement | null>(null);
  const suggestedCommands = !busy && !commandsDismissed && /^\/[^\s]*$/.test(value)
    ? commandsFor(value).filter(command => command.name.startsWith(value))
    : [];
  const navigation = useConversationComposerNavigation({
    value,
    history,
    commandCount: suggestedCommands.length,
    onValueChange: change,
  });
  const insertCommand = (name: string) => {
    change(`${name} `);
    window.requestAnimationFrame(() => {
      const input = composer.current?.querySelector("textarea");
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  const FormElement = withinForm ? "div" : "form";
  return <ui.PanelBody className="dynamic-code-ai-composer">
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
          submit();
        }
      }} onSubmit={event => {
        event.preventDefault();
        submit();
      }} onPaste={onPaste}>
        <ConversationCommandSuggestions commands={suggestedCommands} locale={locale}
          selectedIndex={navigation.selectedCommandIndex} onSelect={insertCommand} />
        {attachments}
        <ui.Form fields={[{ name: "instructions", type: "textarea", placeholder, autoCompact: false, rows: 1 }]}
          values={{ instructions: value }} autoFocus={autoFocus} onChange={(_name, next) => {
            setCommandsDismissed(false);
            navigation.resetHistory();
            change(String(next ?? ""));
          }} />
        <AiProviderPicker locale={locale} />
        <ui.Button variant="icon" type={busy || withinForm ? "button" : "submit"}
          aria-label={busy ? stopLabel : submitLabel}
          title={busy ? stopLabel : submitLabel}
          icon={busy ? <Square size={20} /> : <ArrowUp size={20} />}
          disabled={busy ? stopDisabled : !sendable}
          onClick={busy ? onStop : withinForm ? submit : undefined} />
      </FormElement>
    </ui.PanelBody>;
}

export function QuestionAiConversation({ messages, logLabel, scrollKey, ...composer }: ConversationComposerProps & {
  messages: ReactNode;
  logLabel: string;
  scrollKey: unknown;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [scrollKey]);
  return <>
    <ui.PanelBody className="dynamic-code-ai-log" role="log" aria-live="polite" aria-label={logLabel}>
      <div className="question-ai-messages">
        {messages}
        <div ref={end} />
      </div>
    </ui.PanelBody>
    <ConversationComposer {...composer} />
  </>;
}
