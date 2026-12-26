import { useMemo, useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { uniqueTopicId } from "../domain/v3-topic-id";

export interface V3TopicCreateInput {
  id: string;
  name: string;
  description: string;
  subjects: string[];
  grades: number[];
}

const subjectValues = ["mathematics", "english", "vietnamese", "science", "physics", "chemistry", "biology", "history", "geography"];

export function V3TopicCreateDialog({ locale, existingIds, onClose, onCreate }: {
  locale: AppSettings["locale"];
  existingIds: string[];
  onClose(): void;
  onCreate(input: V3TopicCreateInput): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const [values, setValues] = useState<ui.FormValues>({ name: "", description: "", subjects: [], grades: [] });
  const [errors, setErrors] = useState<ui.FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = useMemo(() => new Set(existingIds), [existingIds]);
  const fields = useMemo<ui.FormSchema[]>(() => [
    { type: "text", name: "name", label: copy.topicName, required: true, requiredMessage: copy.topicNameRequired },
    { type: "textarea", name: "description", label: copy.topicDescription, rows: 2 },
    { type: "multi-select", name: "subjects", label: copy.topicSubjects,
      options: subjectValues.map(value => ({ value, label: copy.subjectOptions[value as keyof typeof copy.subjectOptions] })) },
    { type: "multi-select", name: "grades", label: copy.topicGrades,
      options: Array.from({ length: 13 }, (_, grade) => ({ value: String(grade), label: grade === 0 ? copy.kindergarten : copy.grade.replace("{grade}", String(grade)) })) },
  ], [copy]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = ui.validateSchema(fields, values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    const name = String(values.name).trim();
    setBusy(true);
    setError(null);
    try {
      await onCreate({
        id: uniqueTopicId(name, existing),
        name,
        description: String(values.description ?? "").trim(),
        subjects: Array.isArray(values.subjects) ? values.subjects.map(String) : [],
        grades: Array.isArray(values.grades) ? values.grades.map(Number).filter(Number.isInteger) : [],
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.topicCreateFailed);
      setBusy(false);
    }
  };
  return <ui.DialogFrame presentation="modal" title={copy.createTopic} submitLabel={copy.createTopic}
    cancelLabel={copy.cancel} processingLabel={copy.topicCreating} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={values} errors={errors} onChange={(name, value) => {
      setErrors(current => { const next = { ...current }; delete next[name]; return next; });
      setValues(current => ({ ...current, [name]: value }));
    }} />
  </ui.DialogFrame>;
}
