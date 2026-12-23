import * as ui from "../../../../shared/ui";
import type { CatalogFile, CatalogStatus } from "../../domain/contest-source-candidates";
import type { CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import { V3CoverageSourceFiles } from "../quiz-manager/V3CoverageSourceFiles";
import type en from "../../../../shared/localization/en.json";

export type StructureCopy = typeof en.contestStructure;

const statusTones: Record<CatalogStatus, ui.StatusBadgeTone> = {
  "in-quizzes": "success", "fills-missing": "primary", "no-topic": "warning", "not-paper": "neutral", unplaced: "neutral",
};

/** The source files found for one node of the contests tree, with where each stands against the quizzes. */
export function StructureSourcesDialog({ title, files, copy, coverage, onNavigate, onClose }: {
  title: string; files: CatalogFile[]; copy: StructureCopy; coverage: CoverageCopy; onNavigate(route: string): void; onClose(): void;
}) {
  return <ui.DialogFrame presentation="modal" className="contest-coverage-missing" title={title} busy={false} error={null} hideFooter
    onClose={onClose} onSubmit={event => event.preventDefault()}>
    <V3CoverageSourceFiles rows={files} copy={coverage} ariaLabel={title} emptyText={copy.sourcesEmpty} onNavigate={onNavigate}
      status={{ title: coverage.statusFilter, sortValue: file => file.status, render: file =>
        <ui.StatusBadge tone={statusTones[file.status]}>{coverage.catalogStatus[file.status]}</ui.StatusBadge> }} />
  </ui.DialogFrame>;
}
