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
 * Choosing saves at once. Clicks stay in the cell, so they do not select the row.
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
  const manual = file.manual?.[fact] !== undefined;
  // An empty choice first (not for the type, which every file has), "use detected" last once it was set by hand.
  const choices = [...fact !== "kind" && value ? [{ value: emptyValue, label: "—" }] : [], ...options, ...manual ? [{ value: autoValue, label: copy.autoDetected }] : []];
  const change = (next: string, custom = false) => {
    if (next === value && !custom) return;
    onChange(file, fact, next === autoValue ? null : next === emptyValue ? "" : next, custom);
  };
  return <div className={`source-fact-cell${manual ? " is-manual" : ""}`} title={readOnly ? copy.filteredReadOnly : manual ? copy.setByHand : undefined} onClick={event => event.stopPropagation()}>
    {allowCustom
      ? <ui.ComboSelect value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} customLabel={copy.customValue}
        customPlaceholder={copy.customValuePlaceholder} allowCustom={allowCustom} readOnly={readOnly} onValueChange={change} />
      : <ui.Select value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} readOnly={readOnly} onValueChange={change} />}
  </div>;
}
