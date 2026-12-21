import { useState, type FormEvent } from "react";
import type { AppSettings } from "../../../../shared/domain/models";
import * as ui from "../../../../shared/ui";
import type { ContestCoverage, ContestCoverageConfig } from "../../domain/contest-coverage";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

type LevelRow = { level: string; title: string; from: string; to: string };
type NotHeldRow = { id: string; year: string; level: string; region: string; round: string };

const yearOf = (value: string) => { const year = Number(value); return Number.isInteger(year) && year >= 1950 && year <= 2100 ? year : undefined; };
const all = "*";
/** The main round's option; its stored value is "". */
const main = "main";

/**
 * Edits the coverage settings of a contest folder: its region columns, each level's years, and the slots that
 * were not held. Saved in the folder's manifest with its other settings.
 */
export function V3ContestCoverageSettings({ locale, coverage, onClose, onSave }: {
  locale: AppSettings["locale"]; coverage: ContestCoverage; onClose(): void; onSave(config: ContestCoverageConfig): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contestCoverage;
  const config = coverage.config;
  const [values, setValues] = useState<ui.FormValues>({
    regions: config.regions ?? coverage.regions.filter(Boolean), rounds: (config.rounds ?? coverage.rounds).filter(Boolean),
  });
  const [levels, setLevels] = useState<LevelRow[]>(coverage.levels.map(level => ({
    level: level.topicId, title: level.title,
    from: String(config.levels?.[level.topicId]?.from ?? ""), to: String(config.levels?.[level.topicId]?.to ?? ""),
  })));
  const [notHeld, setNotHeld] = useState<NotHeldRow[]>((config.notHeld ?? []).map((item, index) => ({
    id: String(index), year: String(item.year), level: item.level ?? all, region: item.region ?? all, round: item.round === undefined ? all : item.round || main,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const levelOptions = [{ value: all, label: copy.allLevels }, ...coverage.levels.map(level => ({ value: level.topicId, label: level.title }))];
  const regions = Array.isArray(values.regions) ? values.regions.map(String).filter(Boolean) : [];
  const regionOptions = [{ value: all, label: copy.allRegions }, ...regions.map(region => ({ value: region, label: region }))];
  const rounds = Array.isArray(values.rounds) ? values.rounds.map(String).filter(Boolean) : [];
  const roundOptions = [{ value: all, label: copy.allRounds }, { value: main, label: copy.mainRound }, ...rounds.map(round => ({ value: round, label: round }))];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const levelRanges = Object.fromEntries(levels.flatMap(row => {
      const range = { ...config.levels?.[row.level], from: yearOf(row.from), to: yearOf(row.to) };
      if (range.from === undefined) delete range.from;
      if (range.to === undefined) delete range.to;
      return Object.keys(range).length ? [[row.level, range]] : [];
    }));
    const next: ContestCoverageConfig = {
      ...config,
      ...(regions.length ? { regions } : { regions: undefined }),
      ...(rounds.length ? { rounds: ["", ...rounds] } : { rounds: undefined }),
      levels: levelRanges,
      notHeld: notHeld.flatMap(row => {
        const year = yearOf(row.year);
        return year ? [{ year, ...(row.level !== all ? { level: row.level } : {}), ...(row.region !== all ? { region: row.region } : {}),
          ...(row.round !== all ? { round: row.round === main ? "" : row.round } : {}) }] : [];
      }),
    };
    if (!regions.length) delete next.regions;
    if (!rounds.length) delete next.rounds;
    try { await onSave(next); } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return <ui.DialogFrame presentation="drawer" title={copy.settingsTitle} submitLabel={copy.save} cancelLabel={copy.cancel}
    processingLabel={copy.saving} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
    <ui.Form fields={[
      { type: "multi-tag", name: "regions", label: copy.regions, helper: copy.regionsHelper, placeholder: "Inter" },
      { type: "multi-tag", name: "rounds", label: copy.rounds, helper: copy.roundsHelper, placeholder: "Pre-NE" },
    ]}
      values={values} onChange={(name, value) => setValues(current => ({ ...current, [name]: value }))} />
    <h3 className="contest-coverage-settings-heading">{copy.levelYears}</h3>
    <ui.EditTable<LevelRow> ariaLabel={copy.levelYears} rows={levels} rowKey="level"
      onRowChange={(index, field, value) => setLevels(rows => rows.map((row, at) => at === index ? { ...row, [field]: String(value ?? "") } : row))}
      columns={[
        { key: "title", dataKey: "title", title: copy.level, field: { type: "text", name: "title", readOnly: true },
          renderEdit: ({ row }) => <span className="contest-coverage-settings-level">{row.title}</span> },
        { key: "from", dataKey: "from", title: copy.fromYear, width: 120, field: { type: "number", name: "from", min: 1950, max: 2100, placeholder: copy.auto } },
        { key: "to", dataKey: "to", title: copy.toYear, width: 120, field: { type: "number", name: "to", min: 1950, max: 2100, placeholder: copy.auto } },
      ]} />
    <h3 className="contest-coverage-settings-heading">{copy.notHeldTitle}</h3>
    <ui.EditTable<NotHeldRow> ariaLabel={copy.notHeldTitle} rows={notHeld} rowKey="id" addLabel={copy.addNotHeld} emptyText={copy.noneNotHeld}
      onRowAdd={() => setNotHeld(rows => [...rows, { id: `new-${Date.now()}`, year: String(coverage.years.at(-1) ?? new Date().getFullYear()), level: all, region: all, round: all }])}
      onRowDelete={index => setNotHeld(rows => rows.filter((_, at) => at !== index))}
      onRowChange={(index, field, value) => setNotHeld(rows => rows.map((row, at) => at === index ? { ...row, [field]: String(value ?? "") } : row))}
      columns={[
        { key: "year", dataKey: "year", title: copy.year, width: 110, field: { type: "number", name: "year", min: 1950, max: 2100 } },
        { key: "level", dataKey: "level", title: copy.level, field: { type: "select", name: "level", options: levelOptions, presentation: "dropdown" } },
        { key: "region", dataKey: "region", title: copy.region, width: 150, field: { type: "select", name: "region", options: regionOptions, presentation: "dropdown" } },
        { key: "round", dataKey: "round", title: copy.round, width: 150, field: { type: "select", name: "round", options: roundOptions, presentation: "dropdown" } },
      ]} />
  </ui.DialogFrame>;
}
