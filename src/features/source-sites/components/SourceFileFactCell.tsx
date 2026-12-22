import type { ManualFact } from "../../topics/domain/contest-source-candidates";
import type { SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

/** The value that takes a fact back to what Tools reads (offered once it was set by hand). */
export const autoValue = "__auto";

/**
 * One editable fact of a row: a dropdown of the values known for it, ending with "Other value…" to type a new one.
 * Choosing saves at once. Clicks stay in the cell, so they do not select the row.
 */
export function SourceFileFactCell({ file, fact, value, options, copy, allowCustom, onChange }: {
  file: SourceSiteFile;
  fact: ManualFact;
  value: string;
  options: ui.SelectOption[];
  copy: typeof en.sourceSites;
  /** Typed text it takes; without it, only the options. */
  allowCustom?(text: string): boolean;
  /** `custom`: the value was typed in, to be kept for the other files' dropdowns too. */
  onChange(file: SourceSiteFile, fact: ManualFact, value: string, custom: boolean): void;
}) {
  const manual = file.manual?.[fact] !== undefined;
  const choices = manual ? [...options, { value: autoValue, label: copy.autoDetected }] : options;
  const change = (next: string, custom = false) => { if (next !== value || custom) onChange(file, fact, next === autoValue ? "" : next, custom); };
  return <div className={`source-fact-cell${manual ? " is-manual" : ""}`} title={manual ? copy.setByHand : undefined} onClick={event => event.stopPropagation()}>
    {allowCustom
      ? <ui.ComboSelect value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} customLabel={copy.customValue}
        customPlaceholder={copy.customValuePlaceholder} allowCustom={allowCustom} onValueChange={change} />
      : <ui.Select value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} onValueChange={change} />}
  </div>;
}
