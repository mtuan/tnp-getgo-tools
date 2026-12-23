import { useMemo, type ComponentProps } from "react";
import * as ui from "../../../../shared/ui";
import type { AppSettings, RepositoryViewData } from "../../../../shared/domain/models";
import { v3ContentRoute, v3TopicRelativePath } from "../../domain/content-v3-folders";
import type { MatrixColumn } from "../../domain/contest-matrix";
import { normalizeRound, roundOfFolder } from "../../domain/contest-rounds";
import { useContestCoverage } from "../contest-structure/useContestCoverage";
import { V3FolderContentsTable } from "./V3FolderContentsTable";
import { useNextRoundColumn } from "./useNextRoundColumn";
import { contestCellFromRoute, withContestCell } from "../../domain/contest-routes";
import { gradeTitle } from "../contest-structure/ContestMatrixGrid";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

type FolderTab = "contents" | "coverage";

/** The selected tab of a folder page: `?tab=coverage`, else the contents. */
export function routeTab(route: string | undefined): FolderTab {
  try { return new URL(route ?? "", "app://getgo").searchParams.get("tab") === "coverage" ? "coverage" : "contents"; } catch { return "contents"; }
}

/**
 * A coverage cell's comparison (`?tab=coverage&year=…&grade=…&compare=…`), shown as its own page: its title, and the
 * route back to the Coverage tab with that cell still open.
 */
export function routeCompare(route: string | undefined) {
  const cell = route && routeTab(route) === "coverage" ? contestCellFromRoute(route) : null;
  if (!cell?.compare) return null;
  return {
    back: withContestCell(route!, { ...cell, compare: undefined }),
    title: (locale: AppSettings["locale"]) => `${(locale === "vi" ? vi : en).contestStructure.matrix.compare.title} · ${gradeTitle(cell.grade)} ${cell.year}`,
  };
}

/** The topics (a contest's levels) at or under a folder of Content V3. */
function topicsUnder(snapshot: RepositoryViewData | null, path: string) {
  return (snapshot?.contentV2.topics ?? []).filter(topic => {
    const at = v3TopicRelativePath(topic.filePath);
    return at === path || at.startsWith(`${path}/`);
  });
}

/**
 * The contest's table from the Contests page (same data, marks and compare), with only this folder's columns: the
 * contest's own folder shows them all, a round folder its levels (and that round's levels only the sources have), a
 * level only itself.
 */
function V3FolderCoverage({ locale, route, path, topicIds, isTopic, onNavigate }: {
  locale: AppSettings["locale"]; route: string; path: string; topicIds: string[]; isTopic: boolean; onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).contestStructure;
  const { contests, error, detail } = useContestCoverage(locale, onNavigate);
  const contestFolder = path.split("/")[0];
  const contest = contests?.find(item => item.folder.toLowerCase() === contestFolder.toLowerCase());
  const key = topicIds.join("|");
  // Inside a round folder ("SEAMO/National Round", or a level in it) only that round's columns: a level's topic also
  // names the cells of rounds that have no folder of their own (SEAMO's International papers of Paper A).
  const parts = path.split("/");
  const roundFolder = parts.length >= 3 || (parts.length === 2 && !isTopic) ? parts[1] : undefined;
  const folderRound = roundFolder === undefined ? undefined : normalizeRound(contestFolder, roundOfFolder(roundFolder));
  const scope = useMemo(() => {
    if (!path.includes("/")) return undefined;
    const topics = new Set(key.split("|"));
    return (column: MatrixColumn) => Boolean(column.topicId && topics.has(column.topicId))
      && (folderRound === undefined || column.round === folderRound);
  }, [path, key, folderRound]);
  // A round folder also keeps that round's levels the source sites have but no topic does yet; a level keeps itself.
  const scopeWithSources = useMemo(() => {
    if (!scope || !contest || isTopic) return scope;
    const rounds = new Set(contest.coverage.cells.filter(cell => key.split("|").includes(cell.level)).map(cell => cell.round));
    return (column: MatrixColumn) => scope(column)
      || (!column.topicId && rounds.has(column.round) && (folderRound === undefined || column.round === folderRound));
  }, [scope, contest, key, isTopic, folderRound]);
  if (error) return <ui.ErrorFrame message={copy.loadFailed.replace("{error}", error)} />;
  if (!contests) return <ui.PageLoading label={copy.loading} />;
  if (!contest) return <ui.EmptyState scope="section" title={copy.empty} />;
  return detail(contest, { route, scope: scopeWithSources });
}

/**
 * A Content V3 folder page. A contest folder, a round folder in it and a level (a topic) also get a Coverage tab:
 * the contest's table for that folder only. Other folders show their contents only.
 */
export function V3FolderView({ route, ...table }: ComponentProps<typeof V3FolderContentsTable> & { route?: string }) {
  const { snapshot, currentPath, locale, rootRoute, onRouteChange } = table;
  const copy = (locale === "vi" ? vi : en).contestCoverage;
  const topics = currentPath ? topicsUnder(snapshot, currentPath) : [];
  const nextRoundColumn = useNextRoundColumn(locale, currentPath);
  if (!topics.length) return <V3FolderContentsTable {...table} extraColumns={nextRoundColumn} />;
  const tab = routeTab(route);
  const folderRoute = v3ContentRoute(rootRoute, currentPath);
  return <>
    {!routeCompare(route) && <div className="v3-folder-tabs">
      <ui.Tabs<FolderTab> variant="underline" ariaLabel={copy.tabsLabel} value={tab}
        onChange={next => onRouteChange(next === "coverage" ? `${folderRoute}?tab=coverage` : folderRoute)}
        items={[{ id: "contents", label: copy.tabContents }, { id: "coverage", label: copy.tabCoverage }]} />
    </div>}
    {tab === "coverage"
      ? <V3FolderCoverage locale={locale} route={route ?? `${folderRoute}?tab=coverage`} path={currentPath} topicIds={topics.map(topic => topic.id).sort()}
        isTopic={topics.some(topic => v3TopicRelativePath(topic.filePath) === currentPath)}
        onNavigate={onRouteChange} />
      : <V3FolderContentsTable {...table} />}
  </>;
}
