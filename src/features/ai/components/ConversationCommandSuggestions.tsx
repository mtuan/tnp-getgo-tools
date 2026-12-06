import { useEffect, useRef } from "react";
import type { ConversationCommand } from "../domain/conversation-commands";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function ConversationCommandSuggestions({ commands, locale, selectedIndex = 0, onSelect }: {
  commands: readonly Pick<ConversationCommand, "name" | "description">[];
  locale: "en" | "vi";
  selectedIndex?: number;
  onSelect(command: string): void;
}) {
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => { selected.current?.scrollIntoView({ block: "nearest" }); }, [selectedIndex]);
  if (!commands.length) return null;
  return <div className="question-ai-command-suggestions" role="listbox" aria-label={(locale === "vi" ? vi : en).quizCompare.aiCommands}>
    {commands.map((command, index) => <ui.Button key={command.name} ref={index === selectedIndex ? selected : undefined}
      type="button" variant="text" color="neutral" role="option" aria-selected={index === selectedIndex}
      className={index === selectedIndex ? "is-selected" : ""} onClick={() => onSelect(command.name)}>
      <span>{command.name}</span><span>{command.description[locale]}</span>
    </ui.Button>)}
  </div>;
}
