import { useRef, type KeyboardEvent, type PointerEvent } from "react"

/**
 * A vertical bar that resizes the panel on its right (or left) by dragging, or with the arrow keys. `value` is the
 * panel's width in pixels; `onChange` gets the new width, kept between `min` and `max`.
 */
export function ResizeHandle({ value, min, max, side = "right", ariaLabel, onChange, onCommit, className = "" }: {
  value: number
  min: number
  max: number
  /** Which side of the handle the resized panel is on. */
  side?: "left" | "right"
  ariaLabel: string
  onChange(width: number): void
  /** When a drag or key press ends: the width to keep. */
  onCommit?(width: number): void
  className?: string
}) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const last = useRef(value)
  const clamp = (width: number) => Math.round(Math.min(Math.max(width, min), Math.max(min, max)))
  const set = (width: number) => { last.current = clamp(width); onChange(last.current) }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const delta = event.clientX - start.current.x
    set(start.current.width + (side === "right" ? -delta : delta))
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    start.current = null
    event.currentTarget.releasePointerCapture(event.pointerId)
    onCommit?.(last.current)
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16
    const grow = side === "right" ? "ArrowLeft" : "ArrowRight"
    const shrink = side === "right" ? "ArrowRight" : "ArrowLeft"
    if (event.key !== grow && event.key !== shrink) return
    event.preventDefault()
    set(value + (event.key === grow ? step : -step))
    onCommit?.(last.current)
  }
  return <div role="separator" aria-orientation="vertical" aria-label={ariaLabel} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
    tabIndex={0} className={`ui-resize-handle ${className}`.trim()} onKeyDown={key}
    onPointerDown={event => { start.current = { x: event.clientX, width: value }; last.current = value; event.currentTarget.setPointerCapture(event.pointerId) }}
    onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
}
