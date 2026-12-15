import type { ReactNode } from "react"

/**
 * Text of unbounded length inside a table cell: wraps inside its column, stops after `lines` lines with
 * an ellipsis, and shows the whole text on hover. Use it for notes, reasons, URLs and messages in tables.
 */
export function CellText({ children, title, lines = 2, muted = false, className = "" }: {
  children: ReactNode
  /** Full text for the hover tooltip; defaults to the children when they are a string. */
  title?: string
  lines?: 1 | 2 | 3
  muted?: boolean
  className?: string
}) {
  const tooltip = title ?? (typeof children === "string" ? children : undefined)
  return <span className={`ui-cell-text ui-cell-text-${lines}${muted ? " ui-cell-text-muted" : ""} ${className}`.trim()} title={tooltip}>{children}</span>
}
