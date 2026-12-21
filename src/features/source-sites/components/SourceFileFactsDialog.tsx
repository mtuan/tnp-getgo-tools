import { useState, type FormEvent } from "react";
import type { AppSettings } from "../../../shared/domain/models";
import { manualFactsKey, type ManualFileFacts, type SourceFileKind } from "../../topics/domain/contest-source-candidates";
import type { SourceSiteFile, SourceSiteFileKind } from "../domain/source-sites";
import { errorMessage } from "./error-message";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const fileKinds: Record<SourceSiteFileKind, SourceFileKind> = { quiz: "paper", quizzes: "compilation", answers: "answers", practice: "practice", other: "other" };
type TextFact = "contest" | "level" | "round" | "region";

/**
 * Sets a source file's contest, year, grade, round, region and type by hand. Only what is changed is kept (with what
 * was set before), so reading the PDFs again leaves it alone; Reset goes back to what Tools reads.
 */
export function SourceFileFactsDialog({ locale, file, onClose, onSaved }: {
  locale: AppSettings["locale"];
  file: SourceSiteFile;
  onClose(): void;
  onSaved(): void;
}) {
  const copy = (locale === "vi" ? vi : en).sourceSites;
  const shown = { contest: file.contest ?? "", year: file.year ?? "", level: file.level ?? "", round: file.round ?? "", region: file.region ?? "", kind: file.kind ?? "" };
  const [values, setValues] = useState<ui.FormValues>(shown);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = manualFactsKey({ ...(file.path ? { path: file.path } : {}), url: file.url, ...(file.pages ? { pages: file.pages } : {}) });

  const save = async (facts: ManualFileFacts | null) => {
    setBusy(true);
    setError(null);
    try { await window.getgo.saveSourceFileFacts(key, facts); onSaved(); }
    catch (cause) { setError(`${copy.factsSaveFailed} ${errorMessage(cause)}`); setBusy(false); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const facts: ManualFileFacts = { ...file.manual };
    const changed = (name: keyof typeof shown) => String(values[name] ?? "").trim() !== String(shown[name]).trim();
    for (const name of ["contest", "level", "round", "region"] as TextFact[]) {
      if (!changed(name)) continue;
      const value = String(values[name] ?? "").trim();
      // An emptied round is the main round; another emptied fact goes back to what is read.
      if (value) facts[name] = value; else if (name === "round") facts.round = "main"; else delete facts[name];
    }
    if (changed("year")) { const year = Number(values.year); if (year) facts.year = year; else delete facts.year; }
    if (changed("kind") && values.kind) facts.kind = fileKinds[values.kind as SourceSiteFileKind];
    void save(Object.keys(facts).length ? facts : null);
  };

  return <ui.DialogFrame presentation="drawer" title={copy.factsTitle} description={file.heading ?? (file.path || file.label || file.url)} busy={busy} error={error}
    submitLabel={copy.save} cancelLabel={copy.cancel} processingLabel={copy.saving} onClose={onClose} onSubmit={submit}
    leadingAction={file.manual ? <ui.Button variant="outline" disabled={busy} title={copy.factsResetHelp} onClick={() => void save(null)}>{copy.factsReset}</ui.Button> : undefined}>
    <ui.Form fields={[
      [{ type: "text", name: "contest", label: copy.contest, placeholder: "IKMC", disabled: busy },
        { type: "number", name: "year", label: copy.year, min: 1950, max: 2100, step: 1, disabled: busy }],
      [{ type: "text", name: "level", label: copy.level, placeholder: "grade-3", disabled: busy },
        { type: "text", name: "round", label: copy.round, placeholder: copy.mainRound, helper: copy.factsRoundHelp, disabled: busy }],
      [{ type: "text", name: "region", label: copy.region, placeholder: "Euro", disabled: busy },
        { type: "select", name: "kind", label: copy.fileType, presentation: "dropdown", disabled: busy,
          options: (["quiz", "quizzes", "answers", "practice", "other"] as const).map(kind => ({ value: kind, label: copy[`fileType_${kind}`] })) }],
    ]} values={values} onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))} />
  </ui.DialogFrame>;
}
