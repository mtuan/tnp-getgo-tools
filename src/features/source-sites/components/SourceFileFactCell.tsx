import type { ReactNode } from "react";
import type { ManualFact } from "../../topics/domain/contest-source-candidates";
import type { SourceSiteFile } from "../domain/source-sites";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

/** The value that takes a fact back to what Tools reads (offered once it was set by hand). */
export const autoValue = "__auto";

/**
 * One editable fact of a row: a dropdown of the values the site's files have, where any other can be typed. Choosing
 * saves at once. Clicks stay in the cell, so they do not select the row.
 */
export function SourceFileFactCell({ file, fact, value, options, copy, display, allowCustom, onChange }: {
  file: SourceSiteFile;
  fact: ManualFact;
  value: string;
  options: ui.SelectOption[];
  copy: typeof en.sourceSites;
  /** What the closed cell shows instead of the value's label (a badge). */
  display?: ReactNode;
  /** Typed text it takes; without it, only the options. */
  allowCustom?(text: string): boolean;
  onChange(file: SourceSiteFile, fact: ManualFact, value: string): void;
}) {
  const manual = file.manual?.[fact] !== undefined;
  const choices = manual ? [...options, { value: autoValue, label: copy.autoDetected }] : options;
  const change = (next: string) => { if (next !== value) onChange(file, fact, next === autoValue ? "" : next); };
  return <div className={`source-fact-cell${manual ? " is-manual" : ""}`} title={manual ? copy.setByHand : undefined} onClick={event => event.stopPropagation()}>
    {allowCustom
      ? <ui.ComboSelect value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} searchPlaceholder={copy.typeOrPick}
        customLabel={text => copy.useValue.replace("{value}", text)} allowCustom={allowCustom} onValueChange={change} />
      : <ui.Select value={value} options={choices} placeholder="—" ariaLabel={copy[fact === "kind" ? "fileType" : fact]} onValueChange={change}
        trigger={display} />}
  </div>;
}
