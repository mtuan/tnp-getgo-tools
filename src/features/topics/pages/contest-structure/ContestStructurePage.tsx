import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { setSlotNotHeld, type ContestCoverage, type ContestCoverageConfig } from "../../domain/contest-coverage";
import { contestStructure, problemsOnly, type StructureNode } from "../../domain/contest-structure";
import { coverageCopy, errorText, fill, shortTitles, slotName } from "../quiz-manager/contest-coverage-copy";
import { V3ContestCoverageSettings } from "../quiz-manager/V3ContestCoverageSettings";
import { V3CoverageCompareDialog } from "../quiz-manager/V3CoverageCompareDialog";
import { V3CoverageMissingDialog } from "../quiz-manager/V3CoverageMissingDialog";
import { StructureIdentity, structureColumns, type StructureAction } from "./ContestStructureColumns";
import { StructureSourcesDialog } from "./StructureSourcesDialog";

export const contestsRoute = "/v2/topics/contests";

type Contest = { folder: string; coverage: ContestCoverage };
type Dialog = Extract<StructureAction, { kind: "missing" | "compare" | "sources" | "settings" }>;

/** "grade-3" → "Grade 3", "paper-b" → "Paper B": a level only the source sites have. */
const slugTitle = (slug: string) => slug.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

const toTree = (node: StructureNode): ui.TreeDataRow<StructureNode> =>
  ({ row: node, children: node.children?.map(toTree) });

/**
 * Every contest as one tree, contest › grade › year › round: the structure the contest has (from its quizzes and
 * the source sites), the source files found for each node, and the quizzes it was converted into, with what is
 * missing or duplicated. Leaves open the source files that could fill them or their quizzes side by side.
 */
export function ContestStructurePage({ locale, onNavigate }: { locale: AppSettings["locale"]; onNavigate(route: string): void }) {
  const copy = (locale === "vi" ? vi : en).contestStructure;
  const coverage = coverageCopy(locale);
  const toast = ui.useToast();
  const [contests, setContests] = useState<Contest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState(true);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useCallback(() => window.getgo.loadAllContestCoverage().then(setContests, cause => setError(errorText(cause))), []);
  useEffect(() => { void load(); }, [load]);

  const titles = useMemo(() => new Map((contests ?? []).map(({ folder, coverage: item }) => [folder, shortTitles(item.levels)])), [contests]);
  const trees = useMemo(() => (contests ?? []).map(({ folder, coverage: item }) => contestStructure(folder, item, {
    // "IKLC PreEcolier" → "PreEcolier": the contest is the row above.
    contest: folder, levelTitle: id => (titles.get(folder)?.get(id) ?? id).replace(new RegExp(`^${folder}\\s+`, "i"), ""), slugTitle, mainRound: coverage.mainRound, noYear: copy.noYear,
  })), [contests, titles, coverage.mainRound, copy.noYear]);
  const shown = focus ? trees.map(problemsOnly).filter((node): node is StructureNode => Boolean(node)) : trees;

  const contestOf = (node: StructureNode) => contests?.find(item => item.folder === node.folder);
  const saveConfig = async (folder: string, config: ContestCoverageConfig) => {
    const next = await window.getgo.saveContestCoverageConfig(folder, config);
    setContests(current => current?.map(item => item.folder === folder ? { folder, coverage: next } : item) ?? null);
  };
  const setNotHeld = async (node: StructureNode, notHeld: boolean) => {
    const contest = contestOf(node);
    if (contest && node.cell) await saveConfig(node.folder, setSlotNotHeld(contest.coverage.config, node.cell, notHeld));
  };
  const readPdfs = async (folder: string) => {
    try {
      const result = await window.getgo.readContestSourcePdfs(folder);
      toast.show({ title: result.total ? fill(coverage.readPdfsDone, { read: result.read }) : coverage.readPdfsNone });
      if (result.read) await load();
    } catch (cause) { toast.show({ title: coverage.readPdfsFailed, description: errorText(cause), variant: "error" }); }
  };
  const act = (action: StructureAction) => {
    if (action.kind === "open") onNavigate(action.route);
    else if (action.kind === "expect") void setNotHeld(action.node, false).catch(cause => setError(errorText(cause)));
    else if (action.kind === "read") void readPdfs(action.node.folder);
    else setDialog({ kind: action.kind, node: action.node });
  };
  const columns = structureColumns(copy, coverage, act);
  const name = (node: StructureNode) => node.cell ? `${node.folder} · ${slotName(node.cell, titles.get(node.folder) ?? new Map())}` : node.label;

  return <section className="v2-job-page contest-structure-page">
    <ui.PageHeader title={copy.title} actions={<ui.SegmentedControl ariaLabel={coverage.showLabel} value={focus ? "problems" : "all"}
      onValueChange={value => setFocus(value === "problems")}
      options={[{ value: "problems", label: coverage.showProblems }, { value: "all", label: coverage.showAll }]} />} />
    <p className="contest-coverage-hint">{copy.description}</p>
    {error ? <ui.ErrorFrame message={fill(copy.loadFailed, { error })} />
      : !contests ? <ui.PageLoading label={copy.loading} />
      : <ui.TreeDataTable key={focus ? "problems" : "all"} rows={shown.map(toTree)} columns={columns} rowKey={node => node.key}
          ariaLabel={copy.treeLabel} emptyText={trees.length ? copy.noProblems : copy.empty} horizontalScroll toggleParentOnRowClick
          defaultExpandedKeys={focus ? collectKeys(shown) : shown.map(node => node.key)}
          renderIdentity={(node, depth, toggle) => <StructureIdentity node={node} depth={depth} toggle={toggle} copy={copy} />} />}
    {dialog?.kind === "missing" && dialog.node.cell && <V3CoverageMissingDialog folderPath={dialog.node.folder} cell={dialog.node.cell} copy={coverage}
      slot={name(dialog.node)} candidates={dialog.node.candidates ?? []}
      onNotHeld={async () => { await setNotHeld(dialog.node, true); setDialog(null); }} onClose={() => setDialog(null)} />}
    {dialog?.kind === "compare" && dialog.node.cell && <V3CoverageCompareDialog cell={dialog.node.cell} slot={name(dialog.node)} copy={coverage}
      onNavigate={onNavigate} onClose={() => setDialog(null)} />}
    {dialog?.kind === "sources" && <StructureSourcesDialog title={fill(copy.sourcesTitle, { name: name(dialog.node) })} files={dialog.node.sources}
      copy={copy} coverage={coverage} onClose={() => setDialog(null)} />}
    {dialog?.kind === "settings" && contestOf(dialog.node) && <V3ContestCoverageSettings locale={locale} coverage={contestOf(dialog.node)!.coverage}
      onClose={() => setDialog(null)} onSave={async config => { await saveConfig(dialog.node.folder, config); setDialog(null); }} />}
  </section>;
}

/** Every branch's key, so a filtered tree opens down to what needs work. */
function collectKeys(nodes: StructureNode[]): string[] {
  return nodes.flatMap(node => node.children ? [node.key, ...collectKeys(node.children)] : []);
}
