import { useEffect, useState } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import { coverageCellKey, type ContestCoverage, type CoverageCell, type CoverageLevel, type CoverageQuiz } from "../../domain/contest-coverage";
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

function CoverageSlot({ cell, regionLabel, levelTitle, copy, onNavigate }: {
  cell: CoverageCell; regionLabel: string; levelTitle: string; copy: Copy; onNavigate(route: string): void;
}) {
  if (cell.status === "not-expected" && !cell.extras.length) return <span className="contest-coverage-slot is-empty" aria-hidden="true" />;
  const titles = [...cell.quizzes, ...cell.extras].map(quiz => quiz.title).join("\n");
  const label = fill(copy.slotLabel, { level: levelTitle, year: cell.year, region: regionLabel, status: copy.status[cell.status] }).replace(/\s+/g, " ").trim();
  const first = cell.quizzes[0] ?? cell.extras[0];
  const open = cell.quizzes.length > 1
    ? () => document.getElementById(`coverage-slot-${coverageCellKey(cell.level, cell.year, cell.region)}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
    : first?.route ? () => onNavigate(first.route!) : undefined;
  return <ui.StatusBadge tone={tones[cell.status]} className="contest-coverage-slot" ariaLabel={label}
    title={titles ? `${label}\n${titles}` : label} onClick={open}>
    {regionLabel && <span className="contest-coverage-region">{regionLabel.slice(0, 1)}</span>}{cellMark(cell)}
  </ui.StatusBadge>;
}

function QuizLinks({ quizzes, onNavigate }: { quizzes: CoverageQuiz[]; onNavigate(route: string): void }) {
  return <span className="contest-coverage-links">
    {quizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" disabled={!quiz.route}
      onClick={() => quiz.route && onNavigate(quiz.route)}>{quiz.title}</ui.Button>)}
  </span>;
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
  useEffect(() => {
    let active = true;
    setCoverage(null);
    setError(null);
    window.getgo.loadContestCoverage(folderPath).then(
      result => { if (active) setCoverage(result); },
      reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [folderPath]);

  if (error) return <ui.Banner tone="error">{fill(copy.loadFailed, { error })}</ui.Banner>;
  const cells = new Map((coverage?.cells ?? []).map(cell => [coverageCellKey(cell.level, cell.year, cell.region), cell]));
  const levelTitle = new Map((coverage?.levels ?? []).map(level => [level.topicId, level.title]));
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
    {coverage && !coverage.configured && <ui.Banner tone="info">{copy.inferred}</ui.Banner>}
    {coverage && coverage.regions.length > 1 && <p className="contest-coverage-legend">
      {coverage.regions.map(region => `${region.slice(0, 1)} = ${region}`).join(" · ")}
    </p>}
    <ui.DataTable<CoverageLevel> rows={coverage?.levels ?? []} rowKey={level => level.topicId} ariaLabel={copy.gridLabel}
      loading={!coverage && 6} loadingLabel={copy.loading} emptyText={copy.noLevels} columns={[
        { key: "level", title: copy.level, render: level => <strong>{level.title}</strong> },
        ...years.map(year => ({ key: String(year), title: String(year), align: "center" as const, render: (level: CoverageLevel) =>
          <span className="contest-coverage-cell">{coverage!.regions.map(region => {
            const cell = cells.get(coverageCellKey(level.topicId, year, region));
            return cell ? <CoverageSlot key={region} cell={cell} regionLabel={coverage!.regions.length > 1 ? region : ""}
              levelTitle={level.title} copy={copy} onNavigate={onNavigate} /> : null;
          })}</span> })),
      ]} />
    {shared.length > 0 && <section className="contest-coverage-section">
      <h3>{fill(copy.duplicatesTitle, { count: shared.length })}</h3>
      <ui.DataTable<CoverageCell> rows={shared} rowKey={cell => coverageCellKey(cell.level, cell.year, cell.region)} ariaLabel={copy.duplicatesTitle}
        columns={[
          { key: "slot", title: copy.slot, width: 260, render: cell => <span id={`coverage-slot-${coverageCellKey(cell.level, cell.year, cell.region)}`}>
            {[levelTitle.get(cell.level) ?? cell.level, cell.year, cell.region].filter(Boolean).join(" · ")}</span> },
          { key: "status", title: copy.statusColumn, width: 150, render: cell => <ui.StatusBadge tone={tones[cell.status]}>
            {cell.status === "duplicate" ? copy.status.duplicate : copy.differentPapers}</ui.StatusBadge> },
          { key: "quizzes", title: copy.quizzes, render: cell => <QuizLinks quizzes={cell.quizzes} onNavigate={onNavigate} /> },
        ]} />
    </section>}
    {coverage && coverage.unplaced.length > 0 && <section className="contest-coverage-section">
      <h3>{fill(copy.unplacedTitle, { count: coverage.unplaced.length })}</h3>
      <QuizLinks quizzes={coverage.unplaced} onNavigate={onNavigate} />
    </section>}
  </div>;
}
