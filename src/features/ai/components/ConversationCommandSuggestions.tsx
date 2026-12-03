import type { ConversationCommand } from "../domain/conversation-commands";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function ConversationCommandSuggestions({ commands, locale, onSelect }: {
  commands: readonly Pick<ConversationCommand, "name" | "description">[];
  locale: "en" | "vi";
  onSelect(command: string): void;
}) {
  if (!commands.length) return null;
  return <div className="question-ai-command-suggestions" role="list" aria-label={(locale === "vi" ? vi : en).quizCompare.aiCommands}>
    {commands.map(command => <ui.Button key={command.name} type="button" variant="outline" color="neutral" onClick={() => onSelect(command.name)}>
      <span>{command.name}</span><span>{command.description[locale]}</span>
    </ui.Button>)}
  </div>;
}
