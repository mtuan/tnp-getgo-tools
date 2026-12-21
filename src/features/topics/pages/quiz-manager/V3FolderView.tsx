import { useState, type ComponentProps } from "react";
import * as ui from "../../../../shared/ui";
import { v3ContentRoute } from "../../domain/content-v3-folders";
import { v3FolderRows } from "../../domain/v3-folder-rows";
import { V3ContestCoverage } from "./V3ContestCoverage";
import { V3FolderContentsTable } from "./V3FolderContentsTable";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

type FolderTab = "contents" | "coverage";

/** The selected tab of a folder page: `?tab=coverage`, else the contents. */
function routeTab(route: string | undefined): FolderTab {
  try { return new URL(route ?? "", "app://getgo").searchParams.get("tab") === "coverage" ? "coverage" : "contents"; } catch { return "contents"; }
}

/**
 * A Content V3 folder page. A folder of topics (a contest such as IKMC, whose topics are its levels) also gets a
 * Coverage tab; other folders and topics show their contents only.
 */
export function V3FolderView({ route, ...table }: ComponentProps<typeof V3FolderContentsTable> & { route?: string }) {
  const { snapshot, currentPath, locale, rootRoute, onRouteChange } = table;
  const copy = (locale === "vi" ? vi : en).contestCoverage;
  const [focus, setFocus] = useState(true);
  // A contest's levels sit in it, or in its round folders (SEAMO/National Round, SEAMO/SEAMO X).
  const rows = currentPath && snapshot ? v3FolderRows(snapshot, currentPath) : [];
  const hasLevels = rows.some(row => row.kind === "topic") || Boolean(snapshot && currentPath && !currentPath.includes("/")
    && rows.some(row => row.kind === "folder" && v3FolderRows(snapshot, row.path).some(child => child.kind === "topic")));
  if (!hasLevels) return <V3FolderContentsTable {...table} />;
  const tab = routeTab(route);
  const folderRoute = v3ContentRoute(rootRoute, currentPath);
  return <>
    <div className="v3-folder-tabs">
      <ui.Tabs<FolderTab> variant="underline" ariaLabel={copy.tabsLabel} value={tab}
        onChange={next => onRouteChange(next === "coverage" ? `${folderRoute}?tab=coverage` : folderRoute)}
        items={[{ id: "contents", label: copy.tabContents }, { id: "coverage", label: copy.tabCoverage }]} />
      {tab === "coverage" && <ui.SegmentedControl ariaLabel={copy.showLabel} value={focus ? "problems" : "all"} onValueChange={value => setFocus(value === "problems")}
        options={[{ value: "problems", label: copy.showProblems }, { value: "all", label: copy.showAll }]} />}
    </div>
    {tab === "coverage"
      ? <V3ContestCoverage locale={locale} folderPath={currentPath} focus={focus} onNavigate={onRouteChange} />
      : <V3FolderContentsTable {...table} />}
  </>;
}
