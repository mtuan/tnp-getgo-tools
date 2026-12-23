import { useState } from "react";
import { CircleOff } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { CoverageCell } from "../../domain/contest-coverage";
import type { SourceCandidate } from "../../domain/contest-source-candidates";
import { errorText, fill, type CoverageCopy } from "./contest-coverage-copy";
import { V3CoverageSourceFiles } from "./V3CoverageSourceFiles";

const rowKey = (file: SourceCandidate) => `${file.path}#${file.pages?.join("-") ?? ""}`;

/**
 * A missing slot: the source files that could fill it, best first. A downloaded paper of the same level and year
 * converts straight into the slot; undated files and compilations can only be opened, to look for the paper inside.
 */
export function V3CoverageMissingDialog({ folderPath, cell, slot, candidates, copy, onNotHeld, onClose }: {
  folderPath: string; cell: CoverageCell; slot: string; candidates: SourceCandidate[]; copy: CoverageCopy;
  onNotHeld(): Promise<void>; onClose(): void;
}) {
  const toast = ui.useToast();
  const [converting, setConverting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contestFolder = folderPath.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  const convert = async (file: SourceCandidate) => {
    setConverting(rowKey(file));
    try {
      const placed = await window.getgo.placeContestSourceFile(folderPath, file.path!, { level: cell.level, year: cell.year, round: cell.round }, file.pages);
      await window.getgo.startArchiveV3Import({ includeFiles: [placed], aiProvider: "auto", dynamic: false });
      toast.show({ title: copy.convertStarted, description: copy.convertStartedDescription, job: true });
    } catch (cause) { toast.show({ title: copy.convertFailed, description: errorText(cause), variant: "error" }); }
    finally { setConverting(null); }
  };
  return <ui.DialogFrame presentation="modal" className="contest-coverage-missing" title={fill(copy.missingTitle, { slot })}
    description={copy.missingDescription} busy={false} error={error} onClose={onClose} onSubmit={event => event.preventDefault()}
    footer={<>
      <div className="delete-action"><ui.Button variant="outline" icon={<CircleOff />} title={copy.markNotHeldHint}
        onClick={() => void onNotHeld().then(onClose, cause => setError(errorText(cause)))}>{copy.markNotHeld}</ui.Button></div>
      <ui.Button variant="solid" onClick={onClose}>{copy.close}</ui.Button>
    </>}>
    <V3CoverageSourceFiles rows={candidates} copy={copy} ariaLabel={fill(copy.missingTitle, { slot })} emptyText={copy.noCandidates}
      status={{ title: copy.matchColumn, sortValue: file => file.match, render: file =>
        <ui.StatusBadge tone={file.match === "exact" ? "primary" : "neutral"}>{copy.match[file.match]}</ui.StatusBadge> }}
      convert={file => file.match === "exact" && file.path ? {
        busy: converting === rowKey(file), title: fill(copy.convertHelp, { folder: contestFolder }), run: () => void convert(file),
      } : undefined} />
  </ui.DialogFrame>;
}
