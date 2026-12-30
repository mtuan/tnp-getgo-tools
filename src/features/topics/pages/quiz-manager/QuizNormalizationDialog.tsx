import { useState } from "react";
import { defaultQuestionNormalization, type QuestionNormalization } from "../../../quiz-editor/domain/normalize-question";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import * as ui from "../../../../shared/ui";

const ruleKeys = Object.keys(defaultQuestionNormalization) as Array<keyof QuestionNormalization>;

export function QuizNormalizationDialog({ locale, count, disabled, close, normalize }: {
  locale: "en" | "vi";
  count: number;
  disabled: boolean;
  close(): void;
  normalize(rules: QuestionNormalization): Promise<boolean>;
}) {
  const copy = (locale === "vi" ? vi : en).quizNormalize;
  const [rules, setRules] = useState(defaultQuestionNormalization);
  const [busy, setBusy] = useState(false);
  const selected = Object.values(rules).some(Boolean);
  const all = Object.values(rules).every(Boolean);
  const fields: ui.FormSchema[] = [
    { section: copy.cleanupSection, boxed: true, fields: [
      { name: "all", type: "toggle", presentation: "row", label: copy.selectAll, disabled: busy },
      ...ruleKeys.map((name): ui.FormField => ({
        name, type: "toggle", presentation: "row", label: copy.options[name], disabled: busy,
      })),
    ] },
  ];

  const submit = async () => {
    if (busy || disabled || !selected) return;
    setBusy(true);
    try {
      if (await normalize(rules)) close();
    } finally {
      setBusy(false);
    }
  };

  return <ui.DialogFrame presentation="modal" title={copy.action}
    description={copy.confirmDescription.replace("{count}", String(count))}
    busy={busy} error={null} processingLabel={busy ? copy.processing : undefined}
    cancelLabel={copy.cancel} submitLabel={copy.apply}
    submitDisabled={disabled || !selected}
    onClose={close} onSubmit={() => void submit()}>
    <ui.Form fields={fields} values={{ ...rules, all }} onChange={(name, value) => {
      setRules(current => name === "all"
        ? Object.fromEntries(ruleKeys.map(key => [key, Boolean(value)])) as QuestionNormalization
        : { ...current, [name]: Boolean(value) });
    }} />
  </ui.DialogFrame>;
}
