import type { ReactNode } from "react"

/** Cards to choose from, in equal columns that fill the width. `minWidth` is the narrowest a card gets. */
export function ChoiceCardGrid({ children, minWidth = "11em", ariaLabel, busy }: { children: ReactNode; minWidth?: string; ariaLabel?: string; busy?: boolean }) {
  return <div className="ui-choice-card-grid" role="group" aria-label={ariaLabel} aria-busy={busy || undefined}
    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minWidth}), 1fr))` }}>{children}</div>
}

/** A large card that opens or selects something. `surface="logo"` keeps a white card in dark mode, for logos drawn on white. */
export function ChoiceCard({ children, onClick, selected, align = "center", surface = "default", ariaLabel }: {
  children: ReactNode
  onClick(): void
  /** Set for a card that stays chosen among its neighbours; leave out for one that opens something. */
  selected?: boolean
  align?: "center" | "start"
  surface?: "default" | "logo"
  ariaLabel?: string
}) {
  return <button type="button" className={`ui-choice-card ui-choice-card-${align} ui-choice-card-${surface} ${selected ? "selected" : ""}`.trim()}
    aria-pressed={selected} aria-label={ariaLabel} onClick={onClick}>{children}</button>
}
