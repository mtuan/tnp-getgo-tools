import { useEffect, useState } from "react";
import { CircleOff, ExternalLink, RotateCcw, Settings2 } from "lucide-react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { coverageCellKey, setSlotNotHeld, type ContestCoverage, type ContestCoverageConfig, type CoverageCell, type CoverageLevel, type CoverageQuiz } from "../../domain/contest-coverage";
import { V3ContestCoverageSettings } from "./V3ContestCoverageSettings";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

type Copy = typeof en.contestCoverage;

const tones: Record<CoverageCell["status"], ui.StatusBadgeTone> = {
  have: "success", duplicate: "warning", missing: "danger", "not-held": "neutral", "not-expected": "neutral",
};

const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), text);

/** The short mark a slot shows: the paper count when there are several, ✓, ✕ or – otherwise. */
const cellMark = (cell: CoverageCell) => cell.quizzes.length > 1 ? String(cell.quizzes.length)
  : cell.status === "have" ? "✓" : cell.status === "missing" ? "✕" : "–";

/** Level titles without the part every level shares: "IKMC - Main Round - Ecolier" → "Ecolier". */
function shortTitles(levels: CoverageLevel[]): Map<string, string> {
  const titles = levels.map(level => level.title);
  let prefix = titles.length > 1 ? titles[0] : "";
  for (const title of titles) while (prefix && !title.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const cut = Math.max(prefix.lastIndexOf(" - "), prefix.lastIndexOf(" · "));
  const shared = cut > 0 ? prefix.slice(0, cut + 3) : "";
  return new Map(levels.map(level => [level.topicId, level.title.slice(shared.length) || level.title]));
}

function CoverageSlot({ cell, regionLabel, levelTitle, copy, onNavigate, onNotHeld }: {
  cell: CoverageCell; regionLabel: string; levelTitle: string; copy: Copy;
  onNavigate(route: string): void; onNotHeld(cell: CoverageCell, notHeld: boolean): void;
}) {
  if (cell.status === "not-expected" && !cell.extras.length) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
  const titles = [...cell.quizzes, ...cell.extras].map(quiz => quiz.title).join("\n");
  const label = fill(copy.slotLabel, { level: levelTitle, year: cell.year, region: regionLabel, status: copy.status[cell.status] }).replace(/\s+/g, " ").trim();
  const content = <>{regionLabel && <span className="contest-coverage-region">{regionLabel.slice(0, 1)}</span>}{cellMark(cell)}</>;
  // Missing, not-held and shared slots open a menu at the slot; a slot with one quiz opens it.
  const menu: ui.ActionMenuItem[] | null = cell.status === "missing"
    ? [{ id: "not-held", label: copy.markNotHeld, description: copy.markNotHeldHint, icon: CircleOff, onSelect: () => onNotHeld(cell, true) }]
    : cell.status === "not-held" ? [{ id: "expected", label: copy.markExpected, icon: RotateCcw, onSelect: () => onNotHeld(cell, false) }]
    : cell.quizzes.length + cell.extras.length > 1 ? [
        { id: "heading", type: "label", label: cell.status === "duplicate" ? copy.duplicateHint : copy.severalHint },
        ...[...cell.quizzes, ...cell.extras].map(quiz => ({ id: `${quiz.topicId}/${quiz.quizId}`, label: quiz.title, description: quiz.quizId,
          icon: ExternalLink, disabled: !quiz.route, onSelect: () => quiz.route && onNavigate(quiz.route) })),
      ]
    : null;
  if (menu) return <ui.ActionMenu label={label} items={menu} renderTrigger={props => <button type="button" {...props} title={titles ? `${label}\n${titles}` : label}
    className={`ui-status-badge ui-status-badge-${tones[cell.status]} ui-status-badge-clickable contest-coverage-slot`}>{content}</button>} />;
  const first = cell.quizzes[0] ?? cell.extras[0];
  return <ui.StatusBadge tone={tones[cell.status]} className="contest-coverage-slot" ariaLabel={label}
    title={titles ? `${label}\n${titles}` : label} onClick={first?.route ? () => onNavigate(first.route!) : undefined}>{content}</ui.StatusBadge>;
}

function QuizLinks({ quizzes, onNavigate }: { quizzes: CoverageQuiz[]; onNavigate(route: string): void }) {
  return <span className="contest-coverage-links">
    {quizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" disabled={!quiz.route}
      onClick={() => quiz.route && onNavigate(quiz.route)}>{quiz.title}</ui.Button>)}
  </span>;
}

function CoverageLegend({ copy, regions }: { copy: Copy; regions: string[] }) {
  return <div className="contest-coverage-legend">
    <span><ui.StatusBadge tone="success" className="contest-coverage-slot">✓</ui.StatusBadge>{copy.legend.have}</span>
    <span><ui.StatusBadge tone="success" className="contest-coverage-slot">2</ui.StatusBadge>{copy.legend.several}</span>
    <span><ui.StatusBadge tone="warning" className="contest-coverage-slot">2</ui.StatusBadge>{copy.legend.duplicate}</span>
    <span><ui.StatusBadge tone="danger" className="contest-coverage-slot">✕</ui.StatusBadge>{copy.legend.missing}</span>
    <span><ui.StatusBadge tone="neutral" className="contest-coverage-slot">–</ui.StatusBadge>{copy.legend.notHeld}</span>
    <span><span className="contest-coverage-slot is-empty is-sample" aria-hidden="true" />{copy.legend.blank}</span>
    {regions.length > 1 && <span>{regions.map(region => `${region.slice(0, 1)} = ${region}`).join(" · ")}</span>}
  </div>;
}

/**
 * The Coverage tab of a contest folder: one row per level (topic), one column per year, a mark per region, then
 * the slots that hold more than one paper and the quizzes no year could be read for.
 */
export function V3ContestCoverage({ locale, folderPath, onNavigate }: {
  locale: AppSettings["locale"]; folderPath: string; onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).contestCoverage;
  const [coverage, setCoverage] = useState<ContestCoverage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setCoverage(null);
    setError(null);
    window.getgo.loadContestCoverage(folderPath).then(
      result => { if (active) setCoverage(result); },
      reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [folderPath]);
  const save = async (config: ContestCoverageConfig) => setCoverage(await window.getgo.saveContestCoverageConfig(folderPath, config));
  const setNotHeld = (cell: CoverageCell, notHeld: boolean) => {
    if (!coverage) return;
    void save(setSlotNotHeld(coverage.config, cell, notHeld)).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  if (error) return <ui.Banner tone="error">{fill(copy.loadFailed, { error })}</ui.Banner>;
  const cells = new Map((coverage?.cells ?? []).map(cell => [coverageCellKey(cell.level, cell.year, cell.region), cell]));
  const titles = shortTitles(coverage?.levels ?? []);
  const regions = coverage?.regions ?? [""];
  const years = coverage?.years ?? [];
  // Duplicates first, then slots that hold several different papers.
  const shared = (coverage?.cells ?? []).filter(cell => cell.quizzes.length > 1)
    .sort((a, b) => Number(b.status === "duplicate") - Number(a.status === "duplicate"));
  return <div className="contest-coverage">
    {coverage && <ui.SummaryStrip items={[
      { label: copy.expected, value: coverage.totals.expected },
      { label: copy.status.have, value: coverage.totals.have },
      { label: copy.status.missing, value: coverage.totals.missing },
      { label: copy.status.duplicate, value: coverage.totals.duplicate },
    ]} />}
    <div className="contest-coverage-toolbar">
      <CoverageLegend copy={copy} regions={regions} />
      <ui.Button icon={<Settings2 />} disabled={!coverage} onClick={() => setSettingsOpen(true)}>{copy.settings}</ui.Button>
    </div>
    <div className="contest-coverage-grid">
      <ui.DataTable<CoverageLevel> horizontalScroll rows={coverage?.levels ?? []} rowKey={level => level.topicId} ariaLabel={copy.gridLabel}
        loading={!coverage && 6} loadingLabel={copy.loading} emptyText={copy.noLevels} columns={[
          { key: "level", title: copy.level, width: 200, className: "contest-coverage-level", render: level =>
            <strong title={level.title}>{titles.get(level.topicId)}</strong> },
          ...years.map(year => ({ key: String(year), title: String(year), align: "center" as const, width: regions.length * 46 + 16,
            render: (level: CoverageLevel) => <span className="contest-coverage-cell">{regions.map(region => {
              const cell = cells.get(coverageCellKey(level.topicId, year, region));
              return cell ? <CoverageSlot key={region} cell={cell} regionLabel={regions.length > 1 ? region : ""}
                levelTitle={level.title} copy={copy} onNavigate={onNavigate} onNotHeld={setNotHeld} /> : null;
            })}</span> })),
        ]} />
    </div>
    {shared.length > 0 && <section className="contest-coverage-section">
      <h3>{fill(copy.duplicatesTitle, { count: shared.length })}</h3>
      <ui.DataTable<CoverageCell> rows={shared} rowKey={cell => coverageCellKey(cell.level, cell.year, cell.region)} ariaLabel={copy.duplicatesTitle}
        columns={[
          { key: "slot", title: copy.slot, width: 260, render: cell => <span id={`coverage-slot-${coverageCellKey(cell.level, cell.year, cell.region)}`}>
            {[titles.get(cell.level) ?? cell.level, cell.year, cell.region].filter(Boolean).join(" · ")}</span> },
          { key: "status", title: copy.statusColumn, width: 150, render: cell => <ui.StatusBadge tone={tones[cell.status]}>
            {cell.status === "duplicate" ? copy.status.duplicate : copy.differentPapers}</ui.StatusBadge> },
          { key: "quizzes", title: copy.quizzes, render: cell => <QuizLinks quizzes={cell.quizzes} onNavigate={onNavigate} /> },
        ]} />
    </section>}
    {coverage && coverage.unplaced.length > 0 && <section className="contest-coverage-section">
      <h3>{fill(copy.unplacedTitle, { count: coverage.unplaced.length })}</h3>
      <QuizLinks quizzes={coverage.unplaced} onNavigate={onNavigate} />
    </section>}
    {settingsOpen && coverage && <V3ContestCoverageSettings locale={locale} coverage={coverage} onClose={() => setSettingsOpen(false)}
      onSave={async config => { await save(config); setSettingsOpen(false); }} />}
  </div>;
}
