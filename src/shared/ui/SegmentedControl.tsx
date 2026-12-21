import { useLayoutEffect, useRef, useState } from "react"
import type { SelectOption } from "./Select"

/**
 * A choice of a few options, the chosen one on a thumb that slides to the option picked. The thumb follows the
 * chosen button's place and width, also when the control resizes.
 */
export function SegmentedControl({ value, options, onValueChange, disabled = false, autoFocus = false, ariaLabel, className }: { value?: string; options: SelectOption[]; onValueChange(value: string): void; disabled?: boolean; autoFocus?: boolean; ariaLabel?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null)
  const labels = options.map(option => `${option.value}\u0000${String(option.label)}`).join("\u0001")
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const measure = () => {
      const selected = root.querySelector<HTMLElement>(":scope > button.selected")
      setThumb(current => {
        const next = selected ? { left: selected.offsetLeft, width: selected.offsetWidth } : null
        return current?.left === next?.left && current?.width === next?.width ? current : next
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [value, labels])
  return <div ref={ref} className={["ui-segmented-control", thumb && "has-thumb", className].filter(Boolean).join(" ")} role="radiogroup" aria-label={ariaLabel}>
    {thumb && <span className="ui-segmented-control-thumb" aria-hidden="true" style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }} />}
    {options.map((option, index) => <button type="button" role="radio" aria-checked={option.value === value} className={option.value === value ? "selected" : ""} disabled={disabled} autoFocus={autoFocus && index === 0} onClick={() => onValueChange(option.value)} key={option.value}>{option.label}</button>)}
  </div>
}
