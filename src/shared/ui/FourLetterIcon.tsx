import { createTextContentIcon, parseTextContentIcon, textContentIconBadge, textContentIconFlagEmoji, type TextContentIconBadge, textContentIconColors, textContentIconRows, textContentIconThemes, type TextContentIconTheme } from "../domain/content-icon"
import type { CSSProperties } from "react"
import { contentIconRoundFlagUrl } from "./content-icon-flags"

export const fourLetterIconPrefix = "text:"
export const fourLetterIconThemes = textContentIconThemes
export const fourLetterIconColors = textContentIconColors
export const fourLetterIconThemeGrades = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const
export type FourLetterIconTheme = TextContentIconTheme

export interface FourLetterIconValue {
  code: string
  theme: FourLetterIconTheme
  flag?: string
  region?: string
}

export function parseFourLetterIcon(value?: unknown): FourLetterIconValue | null {
  const icon = parseTextContentIcon(value)
  if (!icon) return null
  return { code: icon.text, theme: icon.theme, flag: icon.flag, region: icon.region }
}

export function encodeFourLetterIcon(code: string, theme: FourLetterIconTheme, badges: { flag?: string; region?: string } = {}) {
  return createTextContentIcon(code, theme, badges)
}

/** The round flag or region badge on the tile's top-right corner. */
function FourLetterIconBadge({ badge }: { badge: TextContentIconBadge }) {
  const flagUrl = badge.kind === "flag" ? contentIconRoundFlagUrl(badge.code) : undefined
  return <span className={`four-letter-icon-badge four-letter-icon-badge-${badge.kind}`} aria-hidden="true">
    {badge.kind === "flag"
      ? flagUrl ? <img src={flagUrl} alt="" draggable={false} /> : <span>{textContentIconFlagEmoji(badge.code)}</span>
      : badge.kind === "emoji"
        ? <span>{badge.emoji}</span>
        : <span style={{ "--badge-characters": Math.max(2, Array.from(badge.text).length) } as CSSProperties}>{badge.text}</span>}
  </span>
}

/**
 * A text icon. A country or region shows as a round badge hanging off the top-right
 * corner; the characters shrink slightly so the badge never covers them.
 */
export function FourLetterIcon({ code, theme = "violet", flag, region, label, className = "" }: { code: string; theme?: FourLetterIconTheme; flag?: string; region?: string; label?: string; className?: string }) {
  const rows = textContentIconRows(code) ?? [code.toLocaleUpperCase(), ""]
  const accessibleText = [...rows, flag, region].filter(Boolean).join(" ")
  const resolvedColor = textContentIconColors[theme]
  const badge = textContentIconBadge(flag, region)
  return <span className={`four-letter-icon ${badge ? "four-letter-icon-has-badge" : ""} ${className}`.replace(/\s+/g, " ").trim()} style={{ "--monogram-border": resolvedColor, "--monogram-from": resolvedColor, "--monogram-to": resolvedColor } as CSSProperties} role="img" aria-label={label ? `${label} (${accessibleText})` : accessibleText}>
    {rows.map((row, rowIndex) => {
      const characters = Array.from(row)
      return <span className="four-letter-icon-row" style={{ "--monogram-columns": Math.max(1, characters.length) } as CSSProperties} aria-hidden="true" key={rowIndex}>
        {characters.map((character, columnIndex) => <span key={columnIndex}>{character}</span>)}
      </span>
    })}
    {badge && <FourLetterIconBadge badge={badge} />}
  </span>
}
