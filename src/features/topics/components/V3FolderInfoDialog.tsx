import { useMemo, useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type V3FolderInfoInput = { name: string; description: string; subjects: string[]; grades: number[] };
const subjectValues = ["mathematics", "english", "vietnamese", "physics", "chemistry", "biology", "history", "geography"];

export function V3FolderInfoDialog({ locale, initial, onClose, onSave, onDelete }: {
  locale: AppSettings["locale"];
  initial: V3FolderInfoInput;
  onClose(): void;
  onSave(input: V3FolderInfoInput): Promise<void>;
  onDelete(): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const [values, setValues] = useState<ui.FormValues>({ ...initial, grades: initial.grades.map(String) });
  const [errors, setErrors] = useState<ui.FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = useMemo<ui.FormSchema[]>(() => [
    { type: "text", name: "name", label: copy.topicName, required: true, requiredMessage: copy.topicNameRequired },
    { type: "textarea", name: "description", label: copy.topicDescription, rows: 3 },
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
    setBusy(true);
    setError(null);
    try {
      await onSave({
        name: String(values.name).trim(), description: String(values.description ?? "").trim(),
        subjects: Array.isArray(values.subjects) ? values.subjects.map(String) : [],
        grades: Array.isArray(values.grades) ? values.grades.map(Number).filter(Number.isInteger) : [],
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.infoSaveFailed);
      setBusy(false);
    }
  };
  return <ui.DialogFrame presentation="drawer" title={copy.editInfo} submitLabel={copy.saveChanges}
    onDelete={onDelete} deleteLabel={copy.deleteTopic} deleteConfirmLabel={copy.deleteTopic}
    deleteConfirmText={copy.deleteTopicConfirm}
    cancelLabel={copy.cancel} processingLabel={copy.savingInfo} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={values} errors={errors} onChange={(name, value) => {
      setErrors(current => { const next = { ...current }; delete next[name]; return next; });
      setValues(current => ({ ...current, [name]: value }));
    }} />
  </ui.DialogFrame>;
}
