import { useMemo, useState } from "react";
import * as ui from "../../../../shared/ui";
import type { CatalogFile, CatalogStatus } from "../../domain/contest-source-candidates";
import { fill, type CoverageCopy } from "./contest-coverage-copy";
import { V3CoverageSourceFiles } from "./V3CoverageSourceFiles";

const statusTones: Record<CatalogStatus, ui.StatusBadgeTone> = {
  "in-quizzes": "success", "fills-missing": "primary", "no-topic": "warning", "not-paper": "neutral", unplaced: "neutral",
};
const statuses = Object.keys(statusTones) as CatalogStatus[];

/**
 * The contest's source catalog: every file the source sites have for it, with the contest, year, level, region
 * and kind read from it, and where it stands against the folder's quizzes.
 */
export function V3CoverageCatalog({ catalog, copy }: { catalog: CatalogFile[]; copy: CoverageCopy }) {
  // Papers that fill a gap or have no topic first: the ones that need a decision.
  const [shown, setShown] = useState<string[]>(["fills-missing", "no-topic"]);
  const rows = useMemo(() => catalog.filter(file => !shown.length || shown.includes(file.status)), [catalog, shown]);
  return <section className="contest-coverage-section">
    <h3>{fill(copy.catalogTitle, { count: catalog.length })}</h3>
    <p className="contest-coverage-hint">{copy.catalogDescription}</p>
    <ui.Form autoFocus={false} values={{ statuses: shown }} fields={[[
      { type: "multi-select", name: "statuses", label: copy.statusFilter, placeholder: copy.allStatuses,
        options: statuses.map(status => ({ value: status, label: `${copy.catalogStatus[status]} (${catalog.filter(file => file.status === status).length})` })) },
    ]]} onChange={(name, value) => { if (name === "statuses" && Array.isArray(value)) setShown(value.map(String)); }} />
    <V3CoverageSourceFiles rows={rows} copy={copy} ariaLabel={copy.catalogLabel} emptyText={copy.catalogEmpty}
      status={{ title: copy.statusFilter, sortValue: file => String(statuses.indexOf(file.status)), render: file =>
        <ui.StatusBadge tone={statusTones[file.status]}>{copy.catalogStatus[file.status]}</ui.StatusBadge> }} />
  </section>;
}
