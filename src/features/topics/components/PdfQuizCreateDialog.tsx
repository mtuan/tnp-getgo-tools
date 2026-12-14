import { useMemo, useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import { parsePdfQuizCreateInput, type PdfQuizCreateInput } from "../../ai/domain/pdf-quiz-create-input";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const emptyInput = (): PdfQuizCreateInput => ({
  sourcePdfPath: "",
  quizId: "",
  title: "",
  description: "",
  year: String(new Date().getFullYear()),
  grade: "",
  round: "main",
  supportedLanguages: ["en", "vi"],
});

function suggestedIdentity(filePath: string) {
  const filename = filePath.split(/[\\/]/).at(-1)?.replace(/\.pdf$/i, "") ?? "";
  const title = filename.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const slug = filename.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const quizId = /^[a-z]/.test(slug) ? slug : `quiz-${slug || "imported"}`;
  return { title, quizId, year: filename.match(/(?:19|20)\d{2}/)?.[0] };
}

export function PdfQuizCreateDialog({ locale, existingIds, onClose, onCreated }: {
  locale: AppSettings["locale"];
  existingIds: string[];
  onClose(): void;
  onCreated(input: PdfQuizCreateInput): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).pdfQuizCreate;
  const [input, setInput] = useState(emptyInput);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ui.FormErrors>({});
  const existing = useMemo(() => new Set(existingIds), [existingIds]);
  const repairing = existing.has(input.quizId);
  const fields = useMemo<ui.FormSchema[]>(() => [
    {
      type: "file", name: "sourcePdfPath", label: copy.sourceFile, required: true, accept: ".pdf,application/pdf",
      helper: copy.sourceFileHelper,
      emptyLabel: copy.dropFile,
      browseLabel: copy.browse,
      onBrowse: () => window.getgo.chooseQuizSourcePdf(locale),
      resolveDroppedFile: file => window.getgo.resolveDroppedFilePath(file),
      onError: () => setError(copy.filePickerFailed),
      rules: { validate: value => typeof value === "string" && value.toLowerCase().endsWith(".pdf") ? null : copy.sourceFileRequired },
    },
    [
      { type: "text", name: "quizId", label: copy.quizId, width: "compact", transformInput: value => value.toLowerCase().replace(/[^a-z0-9_-]/g, ""), rules: {
        pattern: { value: /^[a-z][a-z0-9_-]*$/, message: copy.quizIdInvalid },
      }, helper: repairing ? copy.repairExisting : undefined,
      },
      ...(!repairing ? [{ type: "text", name: "title", label: copy.name } as const] : []),
    ],
    ...(!repairing ? [
      { type: "textarea", name: "description", label: copy.description, rows: 2 },
      [
        { type: "text", name: "year", label: copy.year },
        { type: "text", name: "grade", label: copy.grade },
        { type: "text", name: "round", label: copy.round },
      ],
      { type: "multi-select", name: "supportedLanguages", label: copy.languages, options: [
        { value: "en", label: copy.english }, { value: "vi", label: copy.vietnamese },
      ] },
    ] satisfies ui.FormSchema[] : []),
  ], [copy, locale, repairing]);
  const change = (name: string, value: unknown) => {
    setErrors(current => { const next = { ...current }; delete next[name]; return next; });
    setInput(current => {
      if (name !== "sourcePdfPath" || typeof value !== "string") return ({ ...current, [name]: value }) as PdfQuizCreateInput;
      const suggested = suggestedIdentity(value);
      return { ...current, sourcePdfPath: value, title: current.title || suggested.title,
        quizId: current.quizId || suggested.quizId, year: suggested.year ?? current.year };
    });
  };
  const values: ui.FormValues = { ...input };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = ui.validateSchema(fields, values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    setError(null);
    try { await onCreated(parsePdfQuizCreateInput(input)); }
    catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      setError(`${copy.failed} ${detail}`.trim());
      setBusy(false);
    }
  };
  return <ui.DialogFrame presentation="modal" title={copy.title} submitLabel={repairing ? copy.repair : copy.create} cancelLabel={copy.cancel}
    processingLabel={copy.queueing} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={values} errors={errors} onChange={change} />
  </ui.DialogFrame>;
}
