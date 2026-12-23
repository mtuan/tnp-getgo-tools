import type { AppSettings } from "../../../../shared/domain/models";
import type * as ui from "../../../../shared/ui";
import type { CoverageCell, CoverageLevel } from "../../domain/contest-coverage";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

export type CoverageCopy = typeof en.contestCoverage;

export const coverageCopy = (locale: AppSettings["locale"]): CoverageCopy => (locale === "vi" ? vi : en).contestCoverage;

export const coverageTones: Record<CoverageCell["status"], ui.StatusBadgeTone> = {
  have: "success", duplicate: "warning", missing: "danger", "not-held": "neutral", "not-expected": "neutral",
};

export const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), text);

export const errorText = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** Level titles without the part every level shares: "IKMC - Main Round - Ecolier" → "Ecolier". */
export function shortTitles(levels: CoverageLevel[]): Map<string, string> {
  const titles = levels.map(level => level.title);
  let prefix = titles.length > 1 ? titles[0] : "";
  for (const title of titles) while (prefix && !title.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const cut = Math.max(prefix.lastIndexOf(" - "), prefix.lastIndexOf(" · "));
  const shared = cut > 0 ? prefix.slice(0, cut + 3) : "";
  return new Map(levels.map(level => [level.topicId, level.title.slice(shared.length) || level.title]));
}

/** "Grade 4 · 2020 · Inter · Pre-NE". */
export const slotName = (cell: Pick<CoverageCell, "level" | "year" | "region" | "round">, titles: Map<string, string>) =>
  [titles.get(cell.level) ?? cell.level, cell.year, cell.region, cell.round].filter(Boolean).join(" · ");
