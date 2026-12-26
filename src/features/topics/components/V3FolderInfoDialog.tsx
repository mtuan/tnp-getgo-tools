import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ContentV3FolderMetadataInput } from "../domain/content-v3-folder-metadata";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export type V3FolderInfoInput = { name: { en: string; vi: string }; description: { en: string; vi: string }; subjects: string[]; grades: number[]; folder?: ContentV3FolderMetadataInput };
const subjectValues = ["mathematics", "english", "vietnamese", "science", "physics", "chemistry", "biology", "history", "geography"];

export function V3FolderInfoDialog({ locale, folderPath, initial, onClose, onSave, onDelete }: {
  locale: AppSettings["locale"];
  /** The folder's path below content-v3, to load its kind, logo, rules and website. */
  folderPath: string;
  initial: V3FolderInfoInput;
  onClose(): void;
  onSave(input: V3FolderInfoInput): Promise<void>;
  onDelete(): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const [values, setValues] = useState<ui.FormValues>({ nameEn: initial.name.en, nameVi: initial.name.vi,
    descriptionEn: initial.description.en, descriptionVi: initial.description.vi, subjects: initial.subjects, grades: initial.grades.map(String) });
  const [errors, setErrors] = useState<ui.FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kind, logo, rules and website come from the folder's manifest; the form waits for them.
  const [loaded, setLoaded] = useState(false);
  const [originalLogo, setOriginalLogo] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void window.getgo.getContentV3FolderMetadata(folderPath).then((metadata) => {
      if (!active) return;
      setOriginalLogo(metadata.logo);
      setValues((current) => ({ ...current, kind: metadata.kind, logo: metadata.logo ?? "", rules: metadata.rules, website: metadata.website }));
      setLoaded(true);
    }, (cause) => { if (active) { setError(cause instanceof Error ? cause.message : String(cause)); setLoaded(true); } });
    return () => { active = false; };
  }, [folderPath]);
  const contest = values.kind === "contest";
  const fields = useMemo<ui.FormSchema[]>(() => [
    { type: "select", name: "kind", label: copy.folderKind, options: [{ value: "folder", label: copy.folderKindFolder }, { value: "contest", label: copy.folderKindContest }] },
    { type: "text", name: "nameVi", label: copy.topicNameVi, required: true, requiredMessage: copy.topicNameRequired },
    { type: "text", name: "nameEn", label: copy.topicNameEn, required: true, requiredMessage: copy.topicNameRequired },
    { type: "textarea", name: "descriptionVi", label: copy.topicDescriptionVi, rows: 3 },
    { type: "textarea", name: "descriptionEn", label: copy.topicDescriptionEn, rows: 3 },
    { type: "multi-select", name: "subjects", label: copy.topicSubjects,
      options: subjectValues.map(value => ({ value, label: copy.subjectOptions[value as keyof typeof copy.subjectOptions] })) },
    { type: "multi-select", name: "grades", label: copy.topicGrades,
      options: Array.from({ length: 13 }, (_, grade) => ({ value: String(grade), label: grade === 0 ? copy.kindergarten : copy.grade.replace("{grade}", String(grade)) })) },
    ...(contest ? [
      { type: "image", name: "logo", label: copy.folderLogo, accept: "image/png,image/jpeg,image/webp,image/svg+xml", maxBytes: 2 * 1024 * 1024 },
      { type: "textarea", name: "rules", label: copy.folderRules, rows: 6 },
      { type: "url", name: "website", label: copy.folderWebsite, placeholder: "https://..." },
    ] satisfies ui.FormSchema[] : []),
  ], [copy, contest]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = ui.validateSchema(fields, values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    setError(null);
    try {
      await onSave({
        name: { en: String(values.nameEn).trim(), vi: String(values.nameVi).trim() },
        description: { en: String(values.descriptionEn ?? "").trim(), vi: String(values.descriptionVi ?? "").trim() },
        subjects: Array.isArray(values.subjects) ? values.subjects.map(String) : [],
        grades: Array.isArray(values.grades) ? values.grades.map(Number).filter(Number.isInteger) : [],
        // The logo is sent only when it changed: a new data URI, or null when it was cleared or the folder is no longer a contest.
        folder: {
          kind: contest ? "contest" : "folder",
          logo: !contest || !values.logo ? null : values.logo === originalLogo ? originalLogo && "keep" : String(values.logo),
          rules: contest ? String(values.rules ?? "") : "", website: contest ? String(values.website ?? "") : "",
        },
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
    {!loaded ? <ui.PageLoading label={copy.loadingInfo} /> : <ui.Form fields={fields} values={values} errors={errors} onChange={(name, value) => {
      setErrors(current => { const next = { ...current }; delete next[name]; return next; });
      setValues(current => ({ ...current, [name]: value }));
    }} />}
  </ui.DialogFrame>;
}
