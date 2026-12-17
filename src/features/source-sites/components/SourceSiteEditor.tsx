import { useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import { kangarooArchiveFolder, sourceSiteFileTypes, type SourceSite, type SourceSiteInput } from "../domain/source-sites";
import { errorMessage } from "./error-message";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const emptySite: SourceSiteInput = { kind: "web", name: "", url: "", followPattern: "", render: "html", revealClick: "", downloadPattern: "", fileTypes: ["pdf"], folder: kangarooArchiveFolder, classification: "kangaroo", notes: "" };

/** Creates a source site, or edits and removes one. Removing keeps its downloaded files. */
export function SourceSiteEditor({ locale, site, onClose, onSaved, onDeleted }: {
  locale: AppSettings["locale"];
  /** null creates a site. */
  site: SourceSite | null;
  onClose(): void;
  onSaved(site: SourceSite): void;
  onDeleted(id: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const [values, setValues] = useState<SourceSiteInput>(() => site ? {
    kind: site.kind ?? "web", name: site.name, url: site.url, followPattern: site.followPattern ?? "", render: site.render ?? "html",
    revealClick: site.revealClick ?? "", downloadPattern: site.downloadPattern ?? "", downloadDelaySeconds: site.downloadDelaySeconds, fileTypes: site.fileTypes, folder: site.folder,
    classification: site.classification, notes: site.notes ?? "",
  } : emptySite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kangaroo = values.classification === "kangaroo";
  const folderKind = values.kind === "folder";
  const web = (current: ui.FormValues) => current.kind !== "folder";

  const fields: ui.FormSchema[] = [
    // The kind is chosen once: a website's downloads and a folder's PDFs live in different places.
    { type: "select", name: "kind", label: copy.kind, helper: copy.kindHelper, disabled: busy || Boolean(site), presentation: "segmented",
      options: [{ value: "web", label: copy.kindWeb }, { value: "folder", label: copy.kindFolder }] },
    { type: "text", name: "name", label: copy.name, placeholder: copy.namePlaceholder, required: true, requiredMessage: copy.nameRequired, disabled: busy },
    { type: "url", name: "url", label: copy.url, helper: copy.urlHelper, placeholder: "https://", required: true, requiredMessage: copy.urlRequired, disabled: busy, when: web },
    { type: "select", name: "render", label: copy.render, helper: copy.renderHelper, disabled: busy, presentation: "segmented", when: web,
      options: [{ value: "html", label: copy.renderHtml }, { value: "browser", label: copy.renderBrowser }] },
    { type: "text", name: "revealClick", label: copy.revealClick, helper: copy.revealClickHelper, placeholder: copy.revealClickPlaceholder,
      disabled: busy, when: current => web(current) && current.render === "browser" },
    { type: "text", name: "downloadPattern", label: copy.downloadPattern, helper: copy.downloadPatternHelper, placeholder: copy.downloadPatternPlaceholder, disabled: busy, when: web },
    { type: "number", name: "downloadDelaySeconds", label: copy.downloadDelay, helper: copy.downloadDelayHelper, placeholder: "1.5", min: 0, max: 300, step: 0.5, disabled: busy, when: web },
    { type: "text", name: "followPattern", label: copy.followPattern, when: current => web(current) && current.render !== "browser", helper: copy.followPatternHelper, placeholder: copy.followPatternPlaceholder, disabled: busy },
    { type: "select", name: "classification", label: copy.classification, helper: copy.classificationHelper, disabled: busy, presentation: "segmented", when: web,
      options: [{ value: "kangaroo", label: copy.classificationKangaroo }, { value: "generic", label: copy.classificationGeneric }] },
    [
      { type: "multi-select", name: "fileTypes", label: copy.fileTypes, disabled: busy, when: web,
        options: sourceSiteFileTypes.map(type => ({ value: type, label: type.toUpperCase() })) },
      { type: "text", name: "folder", label: copy.folder, helper: folderKind ? copy.folderHelperLocal : kangaroo ? copy.folderHelper : undefined,
        disabled: busy || (kangaroo && !folderKind) || (folderKind && Boolean(site)), required: true },
    ],
    { type: "textarea", name: "notes", label: copy.notes, rows: 2, disabled: busy },
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = site ? await window.getgo.updateSourceSite(site.id, values) : await window.getgo.createSourceSite(values);
      onSaved(saved);
    } catch (cause) {
      setError(`${copy.saveFailed} ${errorMessage(cause)}`);
      setBusy(false);
    }
  };

  const remove = site ? async () => {
    setBusy(true);
    setError(null);
    try { onDeleted(await window.getgo.deleteSourceSite(site.id)); }
    catch (cause) {
      setError(`${copy.deleteFailed} ${errorMessage(cause)}`);
      setBusy(false);
    }
  } : undefined;

  return <ui.DialogFrame presentation="drawer" title={site ? copy.editTitle : copy.createTitle} busy={busy} error={error}
    submitLabel={site ? copy.save : copy.create} cancelLabel={copy.cancel} processingLabel={copy.saving}
    onDelete={remove} deleteLabel={copy.delete} deleteConfirmText={copy.deleteConfirm} deleteConfirmLabel={copy.deleteConfirmLabel}
    onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={values as unknown as ui.FormValues} onChange={(name, value) => setValues(current => {
      const next = { ...current, [name]: value } as SourceSiteInput;
      if (name === "classification" && value === "kangaroo") next.folder = kangarooArchiveFolder;
      if (name === "kind" && value === "folder") Object.assign(next, { classification: "generic", fileTypes: ["pdf"], folder: next.folder === kangarooArchiveFolder ? "" : next.folder });
      if (name === "kind" && value === "web" && next.classification === "kangaroo") next.folder = kangarooArchiveFolder;
      return next;
    })} />
  </ui.DialogFrame>;
}
