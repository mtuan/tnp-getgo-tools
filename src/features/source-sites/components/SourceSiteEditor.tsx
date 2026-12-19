import { useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import { defaultCrawlDepth, kangarooArchiveFolder, maxCrawlDepth, sourceSiteFileTypes, type SourceSite, type SourceSiteInput } from "../domain/source-sites";

/** The editor's values: "auto" stands for a render or classification left for the scan to decide. */
type EditorValues = Omit<SourceSiteInput, "render" | "classification"> & { render: "auto" | "html" | "browser"; classification: "auto" | "kangaroo" | "generic" };
import { errorMessage } from "./error-message";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** A new website needs only its address: its name and folder come from it, and the scan finds the files. */
const emptySite: EditorValues = { kind: "web", name: "", url: "", followPattern: "", render: "auto", revealClick: "", downloadPattern: "", crawlDepth: defaultCrawlDepth, fileTypes: ["pdf"], folder: "", classification: "auto", notes: "" };

/**
 * Adds a source site from its address alone (or a local folder), or edits and removes one. Editing shows the scan's
 * advanced settings. Removing keeps its downloaded files.
 */
export function SourceSiteEditor({ locale, site, onClose, onSaved, onDeleted }: {
  locale: AppSettings["locale"];
  /** null creates a site. */
  site: SourceSite | null;
  onClose(): void;
  onSaved(site: SourceSite): void;
  onDeleted(id: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const [values, setValues] = useState<EditorValues>(() => site ? {
    kind: site.kind ?? "web", name: site.name, url: site.url, followPattern: site.followPattern ?? "", render: site.render ?? "auto",
    revealClick: site.revealClick ?? "", downloadPattern: site.downloadPattern ?? "", downloadDelaySeconds: site.downloadDelaySeconds, crawlDepth: site.crawlDepth ?? defaultCrawlDepth, fileTypes: site.fileTypes, folder: site.folder,
    classification: site.classification ?? "auto", notes: site.notes ?? "",
  } : emptySite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kangaroo = values.classification === "kangaroo";
  const folderKind = values.kind === "folder";
  const web = (current: ui.FormValues) => current.kind !== "folder";

  const depthField: ui.FormRow = { type: "number", name: "crawlDepth", label: copy.crawlDepth, helper: copy.crawlDepthHelper, min: 1, max: maxCrawlDepth, step: 1, disabled: busy, when: web };

  const advanced: ui.FormSchema = { section: copy.advanced, description: copy.advancedDescription, when: web, fields: [
    { type: "select", name: "render", label: copy.render, helper: copy.renderHelper, disabled: busy, presentation: "segmented",
      options: [{ value: "auto", label: copy.renderAuto }, { value: "html", label: copy.renderHtml }, { value: "browser", label: copy.renderBrowser }] },
    { type: "text", name: "revealClick", label: copy.revealClick, helper: copy.revealClickHelper, placeholder: copy.revealClickPlaceholder,
      disabled: busy, when: current => current.render !== "html" },
    { type: "text", name: "followPattern", label: copy.followPattern, when: current => current.render !== "browser", helper: copy.followPatternHelper, placeholder: copy.followPatternPlaceholder, disabled: busy },
    { type: "text", name: "downloadPattern", label: copy.downloadPattern, helper: copy.downloadPatternHelper, placeholder: copy.downloadPatternPlaceholder, disabled: busy },
    { type: "number", name: "downloadDelaySeconds", label: copy.downloadDelay, helper: copy.downloadDelayHelper, placeholder: "1.5", min: 0, max: 300, step: 0.5, disabled: busy },
    { type: "select", name: "classification", label: copy.classification, helper: copy.classificationHelper, disabled: busy, presentation: "segmented",
      options: [{ value: "auto", label: copy.classificationAuto }, { value: "kangaroo", label: copy.classificationKangaroo }, { value: "generic", label: copy.classificationGeneric }] },
    [
      { type: "multi-select", name: "fileTypes", label: copy.fileTypes, disabled: busy,
        options: sourceSiteFileTypes.map(type => ({ value: type, label: type.toUpperCase() })) },
      { type: "text", name: "folder", label: copy.folder, helper: kangaroo ? copy.folderHelper : undefined, disabled: busy || kangaroo, required: true },
    ],
  ] };

  const fields: ui.FormSchema[] = site ? [
    { type: "text", name: "name", label: copy.name, placeholder: copy.namePlaceholder, required: true, requiredMessage: copy.nameRequired, disabled: busy },
    { type: "url", name: "url", label: copy.url, helper: copy.urlHelper, placeholder: "https://", required: true, requiredMessage: copy.urlRequired, disabled: busy, when: web },
    { type: "text", name: "folder", label: copy.folder, helper: copy.folderHelperLocal, disabled: true, required: true, when: current => !web(current) },
    { type: "textarea", name: "notes", label: copy.notes, rows: 2, disabled: busy },
    depthField,
    advanced,
  ] : [
    // The kind is chosen once: a website's downloads and a folder's PDFs live in different places.
    { type: "select", name: "kind", label: copy.kind, helper: folderKind ? copy.kindHelper : undefined, disabled: busy, presentation: "segmented",
      options: [{ value: "web", label: copy.kindWeb }, { value: "folder", label: copy.kindFolder }] },
    { type: "url", name: "url", label: copy.createUrl, helper: copy.createUrlHelper, placeholder: "https://", required: true, requiredMessage: copy.urlRequired, disabled: busy, when: web },
    depthField,
    { type: "text", name: "name", label: copy.name, placeholder: copy.namePlaceholder, required: true, requiredMessage: copy.nameRequired, disabled: busy, when: current => !web(current) },
    { type: "text", name: "folder", label: copy.folder, helper: copy.folderHelperLocal, disabled: busy, required: true, when: current => !web(current) },
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const input: SourceSiteInput = {
        ...values, render: values.render === "auto" ? undefined : values.render,
        classification: values.classification === "auto" ? undefined : values.classification,
      };
      const saved = site ? await window.getgo.updateSourceSite(site.id, input) : await window.getgo.createSourceSite(input);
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
      const next = { ...current, [name]: value } as EditorValues;
      if (name === "classification" && value === "kangaroo") next.folder = kangarooArchiveFolder;
      if (name === "kind") Object.assign(next, { classification: value === "folder" ? "generic" : "auto", fileTypes: ["pdf"], folder: "" });
      return next;
    })} />
  </ui.DialogFrame>;
}
