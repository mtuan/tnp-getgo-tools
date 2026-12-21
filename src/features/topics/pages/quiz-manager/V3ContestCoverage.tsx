import { useEffect, useState } from "react";
import { ExternalLink, RotateCcw, Settings2 } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { coverageCellKey, setSlotNotHeld, type ContestCoverage, type ContestCoverageConfig, type CoverageCell, type CoverageQuiz } from "../../domain/contest-coverage";
import type { SourceCandidate } from "../../domain/contest-source-candidates";
import { coverageCopy, coverageTones, errorText, fill, shortTitles, slotName, type CoverageCopy } from "./contest-coverage-copy";
import { V3ContestCoverageSettings } from "./V3ContestCoverageSettings";
import { V3CoverageCatalog } from "./V3CoverageCatalog";
import { V3CoverageCompareDialog } from "./V3CoverageCompareDialog";
import { V3CoverageMissingDialog } from "./V3CoverageMissingDialog";

/** The short mark a slot shows: the paper count when there are several, ✓, ✕ (↓ when a source has the paper) or –. */
function cellMark(cell: CoverageCell, candidates: SourceCandidate[] | undefined) {
  if (cell.quizzes.length > 1) return String(cell.quizzes.length);
  if (cell.status === "have") return "✓";
  if (cell.status !== "missing") return "–";
  return candidates?.some(file => file.match === "exact") ? "↓" : candidates?.length ? "?" : "✕";
}

type SlotAction = { kind: "missing" | "compare"; cell: CoverageCell };

/** The short sub-column mark of a round: "Pre-NE" → "PN", "Round 2" → "R2", "Final" → "F". */
export const roundMark = (round: string) => round.split(/[\s-]+/).map(word => /^\d+$/.test(word) ? word : word[0]?.toUpperCase() ?? "").join("");

function CoverageSlot({ cell, candidates, regionLabel, roundLabel, levelTitle, copy, onNavigate, onOpen, onNotHeld }: {
  cell: CoverageCell; candidates?: SourceCandidate[]; regionLabel: string; roundLabel: string; levelTitle: string; copy: CoverageCopy;
  onNavigate(route: string): void; onOpen(action: SlotAction): void; onNotHeld(cell: CoverageCell, notHeld: boolean): void;
}) {
  if (cell.status === "not-expected" && !cell.extras.length) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
  const titles = [...cell.quizzes, ...cell.extras].map(quiz => quiz.title).join("\n");
  const found = candidates?.length ? ` · ${fill(copy.foundCount, { count: candidates.length })}` : "";
  const label = `${fill(copy.slotLabel, { level: levelTitle, year: cell.year, region: [regionLabel, roundLabel].filter(Boolean).join(" "), status: copy.status[cell.status] }).replace(/\s+/g, " ").trim()}${found}`;
  const prefix = `${regionLabel.slice(0, 1)}${roundLabel ? roundMark(roundLabel) : ""}`;
  const content = <>{prefix && <span className="contest-coverage-region">{prefix}</span>}{cellMark(cell, candidates)}</>;
  const tone = cell.status === "missing" && candidates?.some(file => file.match === "exact") ? "primary" : coverageTones[cell.status];
  const title = titles ? `${label}\n${titles}` : label;
  // Not held: a menu to expect the paper again. Missing: its source files. Several quizzes: side by side. One: open it.
  if (cell.status === "not-held") return <ui.ActionMenu label={label} items={[{ id: "expected", label: copy.markExpected, icon: RotateCcw, onSelect: () => onNotHeld(cell, false) }]}
    renderTrigger={props => <button type="button" {...props} title={title}
      className={`ui-status-badge ui-status-badge-${tone} ui-status-badge-clickable contest-coverage-slot`}>{content}</button>} />;
  const all = [...cell.quizzes, ...cell.extras];
  const open = cell.status === "missing" ? () => onOpen({ kind: "missing", cell })
    : all.length > 1 ? () => onOpen({ kind: "compare", cell })
    : all[0]?.route ? () => onNavigate(all[0].route!) : undefined;
  return <ui.StatusBadge tone={tone} className="contest-coverage-slot" ariaLabel={label} title={title} onClick={open}>{content}</ui.StatusBadge>;
}

function QuizLinks({ quizzes, onNavigate }: { quizzes: CoverageQuiz[]; onNavigate(route: string): void }) {
  return <span className="contest-coverage-links">
    {quizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" icon={<ExternalLink />} disabled={!quiz.route}
      onClick={() => quiz.route && onNavigate(quiz.route)}>{quiz.title}</ui.Button>)}
  </span>;
}

function CoverageLegend({ copy, regions, rounds }: { copy: CoverageCopy; regions: string[]; rounds: string[] }) {
  const sample = (tone: ui.StatusBadgeTone, mark: string, text: string) =>
    <span><ui.StatusBadge tone={tone} className="contest-coverage-slot">{mark}</ui.StatusBadge>{text}</span>;
  return <div className="contest-coverage-legend">
    {sample("success", "✓", copy.legend.have)}
    {sample("success", "2", copy.legend.several)}
    {sample("warning", "2", copy.legend.duplicate)}
    {sample("primary", "↓", copy.legend.found)}
    {sample("danger", "?", copy.legend.foundUndated)}
    {sample("danger", "✕", copy.legend.missing)}
    {sample("neutral", "–", copy.legend.notHeld)}
    <span><span className="contest-coverage-slot is-empty is-sample" aria-hidden="true" />{copy.legend.blank}</span>
    {regions.length > 1 && <span>{regions.map(region => `${region.slice(0, 1)} = ${region}`).join(" · ")}</span>}
    {rounds.length > 1 && <span>{rounds.map(round => round ? `${roundMark(round)} = ${round}` : `${copy.round}: ${copy.mainRound}`).join(" · ")}</span>}
  </div>;
}

const needsWork = (cell: CoverageCell) => cell.status === "missing" || cell.status === "duplicate";

/**
 * The Coverage tab of a contest folder: one row per year, one column per level (topic), a mark per region; a
 * missing slot opens the source files that could fill it, a slot with several quizzes opens them side by side.
 * Below: the contest's source catalog and the quizzes no year could be read for.
 */
export function V3ContestCoverage({ locale, folderPath, onNavigate }: {
  locale: AppSettings["locale"]; folderPath: string; onNavigate(route: string): void;
}) {
  const copy = coverageCopy(locale);
  const [coverage, setCoverage] = useState<ContestCoverage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focus, setFocus] = useState(true);
  const [action, setAction] = useState<SlotAction | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  useEffect(() => {
    let active = true;
    if (!loadCount) setCoverage(null);
    setError(null);
    window.getgo.loadContestCoverage(folderPath).then(
      result => { if (active) setCoverage(result); },
      reason => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [folderPath, loadCount]);
  const save = async (config: ContestCoverageConfig) => setCoverage(await window.getgo.saveContestCoverageConfig(folderPath, config));
  const setNotHeld = async (cell: CoverageCell, notHeld: boolean) => { if (coverage) await save(setSlotNotHeld(coverage.config, cell, notHeld)); };

  if (error) return <ui.Banner tone="error">{fill(copy.loadFailed, { error })}</ui.Banner>;
  const allCells = coverage?.cells ?? [];
  const cells = new Map(allCells.map(cell => [coverageCellKey(cell.level, cell.year, cell.region, cell.round), cell]));
  const candidates = coverage?.sources?.cells ?? {};
  const titles = shortTitles(coverage?.levels ?? []);
  const regions = coverage?.regions ?? [""];
  const rounds = coverage?.rounds ?? [""];
  const slots = regions.flatMap(region => rounds.map(round => ({ region, round })));
  // Focus: only the years and levels that have a missing or duplicated slot.
  const levels = (coverage?.levels ?? []).filter(level => !focus || allCells.some(cell => cell.level === level.topicId && needsWork(cell)));
  const years = (coverage?.years ?? []).filter(year => !focus || allCells.some(cell => cell.year === year && needsWork(cell))).reverse();
  const slot = (level: string, year: number, region: string, round: string) => {
    const key = coverageCellKey(level, year, region, round);
    const cell = cells.get(key);
    if (!cell) return null;
    if (focus && !needsWork(cell)) return <span key={key} className="contest-coverage-slot is-empty" aria-hidden="true" />;
    return <CoverageSlot key={key} cell={cell} candidates={candidates[key]} regionLabel={regions.length > 1 ? region : ""}
      roundLabel={rounds.length > 1 ? round || copy.mainRound : ""}
      levelTitle={titles.get(level) ?? level} copy={copy} onNavigate={onNavigate} onOpen={setAction}
      onNotHeld={(target, notHeld) => void setNotHeld(target, notHeld).catch(reason => setError(errorText(reason)))} />;
  };
  return <div className="contest-coverage">
    {coverage && <ui.SummaryStrip items={[
      { label: copy.expected, value: coverage.totals.expected },
      { label: copy.status.have, value: coverage.totals.have },
      { label: copy.status.missing, value: coverage.totals.missing },
      { label: copy.status.duplicate, value: coverage.totals.duplicate },
    ]} />}
    <div className="contest-coverage-toolbar">
      <ui.SegmentedControl ariaLabel={copy.showLabel} value={focus ? "problems" : "all"} onValueChange={value => setFocus(value === "problems")}
        options={[{ value: "problems", label: copy.showProblems }, { value: "all", label: copy.showAll }]} />
      <ui.Button icon={<Settings2 />} disabled={!coverage} onClick={() => setSettingsOpen(true)}>{copy.settings}</ui.Button>
    </div>
    <CoverageLegend copy={copy} regions={regions} rounds={rounds} />
    <div className="contest-coverage-grid">
      <ui.DataTable<number> horizontalScroll rows={years} rowKey={year => String(year)} ariaLabel={copy.gridLabel}
        loading={!coverage && 6} loadingLabel={copy.loading} emptyText={coverage?.levels.length ? copy.noProblems : copy.noLevels} columns={[
          { key: "year", title: copy.year, width: 80, className: "contest-coverage-year", render: year => <strong>{year}</strong> },
          ...levels.map(level => ({ key: level.topicId, title: titles.get(level.topicId) ?? level.title, align: "center" as const,
            width: Math.max(slots.length * 52 + 16, 96), render: (year: number) =>
              <span className="contest-coverage-cell">{slots.map(item => slot(level.topicId, year, item.region, item.round))}</span> })),
        ]} />
    </div>
    {coverage?.sources && <V3CoverageCatalog folderPath={folderPath} catalog={coverage.sources.catalog} copy={copy}
      onRead={() => setLoadCount(count => count + 1)} />}
    {coverage && coverage.unplaced.length > 0 && <section className="contest-coverage-section">
      <h3>{fill(copy.unplacedTitle, { count: coverage.unplaced.length })}</h3>
      <QuizLinks quizzes={coverage.unplaced} onNavigate={onNavigate} />
    </section>}
    {action?.kind === "missing" && <V3CoverageMissingDialog folderPath={folderPath} cell={action.cell} copy={copy}
      slot={slotName(action.cell, titles)} candidates={candidates[coverageCellKey(action.cell.level, action.cell.year, action.cell.region, action.cell.round)] ?? []}
      onNotHeld={() => setNotHeld(action.cell, true)} onClose={() => setAction(null)} />}
    {action?.kind === "compare" && <V3CoverageCompareDialog cell={action.cell} slot={slotName(action.cell, titles)} copy={copy}
      onNavigate={onNavigate} onClose={() => setAction(null)} />}
    {settingsOpen && coverage && <V3ContestCoverageSettings locale={locale} coverage={coverage} onClose={() => setSettingsOpen(false)}
      onSave={async config => { await save(config); setSettingsOpen(false); }} />}
  </div>;
}
