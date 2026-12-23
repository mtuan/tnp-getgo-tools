import { startTransition, useEffect, useState } from "react";
import type { ManualFact } from "../../topics/domain/contest-source-candidates";
import type { SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

/** The value that takes a fact back to what Tools reads (offered once it was set by hand). */
export const autoValue = "__auto";
/** The value that clears a fact: the file has none. */
export const emptyValue = "__empty";

/**
 * One editable fact of a row: a dropdown of the values known for it, ending with "Other value…" to type a new one.
 * Choosing shows in the cell at once; the table and the save follow after it is drawn (a transition), since every
 * row of a long table draws again. Clicks stay in the cell, so they do not select the row.
 */
export function SourceFileFactCell({ file, fact, value, options, copy, allowCustom, readOnly, onChange }: {
  file: SourceSiteFile;
  fact: ManualFact;
  value: string;
  options: ui.SelectOption[];
  copy: typeof en.sourceSites;
  /** Shown but not changeable (its column is filtered). */
  readOnly?: boolean;
  /** Typed text it takes; without it, only the options. */
  allowCustom?(text: string): boolean;
  /** `custom`: the value was typed in, to be kept for the other files' dropdowns too. */
  /** `value`: null takes the fact back to what is read, "" clears it. `custom`: typed in, to be kept for the other files too. */
  onChange(file: SourceSiteFile, fact: ManualFact, value: string | null, custom: boolean): void;
}) {
  // The value just chosen, until the row itself shows it (or another value).
  const [picked, setPicked] = useState<string>();
  useEffect(() => setPicked(undefined), [value]);
  const shown = picked ?? value;
  const manual = file.manual?.[fact] !== undefined;
  // An empty choice first (not for the type, which every file has), "use detected" last once it was set by hand.
  const choices = [...fact !== "kind" && shown ? [{ value: emptyValue, label: "—" }] : [], ...options, ...manual ? [{ value: autoValue, label: copy.autoDetected }] : []];
  const change = (next: string, custom = false) => {
    if (next === shown && !custom) return;
    // "Use detected" shows once the site is read again; another value shows now.
    if (next !== autoValue) setPicked(next === emptyValue ? "" : next);
    startTransition(() => onChange(file, fact, next === autoValue ? null : next === emptyValue ? "" : next, custom));
  };
  return <div className={`source-fact-cell${manual ? " is-manual" : ""}`} title={readOnly ? copy.filteredReadOnly : manual ? copy.setByHand : undefined} onClick={event => event.stopPropagation()}>
    {allowCustom
      ? <ui.ComboSelect value={shown} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} customLabel={copy.customValue}
        customPlaceholder={copy.customValuePlaceholder} allowCustom={allowCustom} readOnly={readOnly} onValueChange={change} />
      : <ui.Select value={shown} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} readOnly={readOnly} onValueChange={change} />}
  </div>;
}
