import { useState } from "react";
import { defaultQuestionNormalization, type QuestionNormalization } from "../../../quiz-editor/domain/normalize-question";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import * as ui from "../../../../shared/ui";

const ruleKeys = Object.keys(defaultQuestionNormalization) as Array<keyof QuestionNormalization>;

export function QuizNormalizationDialog({ locale, count, disabled, close, normalize, queueArtwork }: {
  locale: "en" | "vi";
  count: number;
  disabled: boolean;
  close(): void;
  normalize(rules: QuestionNormalization): Promise<boolean>;
  queueArtwork?: () => Promise<boolean>;
}) {
  const copy = (locale === "vi" ? vi : en).quizNormalize;
  const [rules, setRules] = useState(defaultQuestionNormalization);
  const [artwork, setArtwork] = useState(false);
  const [phase, setPhase] = useState<"editing" | "normalizing" | "queueing">("editing");
  const busy = phase !== "editing";
  const selected = Object.values(rules).some(Boolean);
  const fields: ui.FormSchema[] = [
    { section: copy.cleanupSection, boxed: true, fields: ruleKeys.map(name => ({
      name, type: "toggle", presentation: "row", label: copy.options[name], disabled: busy,
    })) },
    { section: copy.artworkSection, boxed: true, fields: [{
      name: "artwork", type: "toggle", presentation: "row", label: copy.artworkAll,
      helper: queueArtwork ? copy.artworkHelp : copy.artworkUnavailable, disabled: busy || !queueArtwork,
    }] },
  ];

  const submit = async () => {
    if (busy || disabled || (!selected && !artwork)) return;
    try {
      if (selected) {
        setPhase("normalizing");
        if (!await normalize(rules)) return;
      }
      if (artwork && queueArtwork) {
        setRules(Object.fromEntries(ruleKeys.map(key => [key, false])) as QuestionNormalization);
        setPhase("queueing");
        if (!await queueArtwork()) return;
      }
      close();
    } finally {
      setPhase("editing");
    }
  };

  return <ui.DialogFrame presentation="modal" title={copy.action}
    description={copy.confirmDescription.replace("{count}", String(count))}
    busy={busy} error={null} processingLabel={phase === "normalizing" ? copy.processing : undefined}
    cancelLabel={copy.cancel} submitLabel={selected ? copy.apply : copy.queue}
    submitDisabled={disabled || (!selected && !(artwork && queueArtwork))}
    onClose={close} onSubmit={() => void submit()}>
    <ui.Form fields={fields} values={{ ...rules, artwork }} onChange={(name, value) => {
      if (name === "artwork") setArtwork(Boolean(value));
      else setRules(current => ({ ...current, [name]: Boolean(value) }));
    }} />
  </ui.DialogFrame>;
}
