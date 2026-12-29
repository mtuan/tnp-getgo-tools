import { ArrowLeftRight, ChevronLeft, ChevronRight } from "lucide-react"
import { createPortal } from "react-dom"
import { useEffect } from "react"
import { Button } from "./Button"
import { useSelectDropdown } from "./Select"
import { adjacentQuestionValue, questionStepShortcut, withQuestionStepShortcut } from "./question-navigation"

export interface QuestionNavigationItem {
  value: string
  label: string
  description?: string
  reviewed?: boolean
  /** Shown instead of the review state, for a question that is neither reviewed nor waiting for review. */
  ignoredLabel?: string
  /** Highlights the question beside its review state. The label is shown in the list, the title as a tooltip. */
  highlight?: { label: string; title: string }
}

export function QuestionNavigator({ value, items, disabled = false, keyboardNavigation = false, onValueChange }: {
  value: string
  items: QuestionNavigationItem[]
  disabled?: boolean
  keyboardNavigation?: boolean
  onValueChange(value: string): void
}) {
  const dropdown = useSelectDropdown()
  const index = items.findIndex(item => item.value === value)
  const selected = items[index]
  const navigate = (direction: -1 | 1, unreviewedOnly: boolean) => {
    const next = adjacentQuestionValue(items, value, direction, unreviewedOnly)
    if (next !== undefined) onValueChange(next)
  }
  useEffect(() => {
    if (!keyboardNavigation) return
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = questionStepShortcut(event)
      if (!direction || disabled || event.defaultPrevented || event.repeat || event.isComposing) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"], .monaco-editor, [role="dialog"]')
        || document.querySelector('[role="dialog"][aria-modal="true"]')) return
      event.preventDefault()
      dropdown.setOpen(false)
      const next = adjacentQuestionValue(items, value, direction, false)
      if (next !== undefined) onValueChange(next)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [keyboardNavigation, disabled, items, value, onValueChange, dropdown.setOpen])
  useEffect(() => {
    if (!dropdown.open) return
    const frame = window.requestAnimationFrame(() => {
      dropdown.menuRef.current
        ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
        ?.scrollIntoView({ block: "center" })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [dropdown.open, dropdown.menuRef, value])
  const stepTitle = (label: string, direction: -1 | 1) => keyboardNavigation ? withQuestionStepShortcut(label, direction) : label
  const reviewStatus = (item: QuestionNavigationItem) => item.ignoredLabel ? <span className="ui-question-navigator-review ignored">{item.ignoredLabel}</span> : <span className={`ui-question-navigator-review ${item.reviewed ? "reviewed" : "pending"}`}>{item.reviewed ? "Reviewed" : "Pending"}</span>
  const highlightMark = ({ highlight }: QuestionNavigationItem, compact: boolean) => highlight && <span className="ui-question-navigator-highlight"
    title={highlight.title} aria-label={compact ? highlight.label : undefined} role={compact ? "img" : undefined}><ArrowLeftRight size={11} aria-hidden="true" />{!compact && highlight.label}</span>
  const optionLabel = (item: QuestionNavigationItem) => <span className="ui-question-navigator-option"><span><strong>{item.label}</strong>{item.description && <small>{item.description}</small>}</span>{item.highlight ? <span className="ui-question-navigator-states">{highlightMark(item, false)}{reviewStatus(item)}</span> : reviewStatus(item)}</span>
  return <div className={`ui-question-navigator ${dropdown.open ? "open" : ""}`} aria-label="Question navigation" ref={dropdown.ref}>
    <Button className="ui-question-navigator-step" variant="icon" icon={<ChevronLeft />} disabled={disabled || index <= 0} aria-label="Previous question" title={stepTitle("Previous question", -1)} onClick={(event) => navigate(-1, event.metaKey)} />
    <button className="ui-question-navigator-trigger" type="button" disabled={disabled} aria-label="Select question" aria-haspopup="listbox" aria-expanded={dropdown.open} onClick={() => dropdown.setOpen(open => !open)}><strong>{selected?.label ?? "Select question"}</strong>{selected && highlightMark(selected, true)}{selected && reviewStatus(selected)}</button>
    <Button className="ui-question-navigator-step" variant="icon" icon={<ChevronRight />} disabled={disabled || index < 0 || index >= items.length - 1} aria-label="Next question" title={stepTitle("Next question", 1)} onClick={(event) => navigate(1, event.metaKey)} />
    {dropdown.open && createPortal(<div className="ui-question-navigator-menu" ref={dropdown.menuRef} role="listbox" style={{ left: dropdown.position.menuLeft, width: dropdown.position.width, top: dropdown.openUp ? "auto" : dropdown.position.top, bottom: dropdown.openUp ? dropdown.position.bottom : "auto" }}>{items.map(item => <button type="button" role="option" aria-selected={item.value === value} className={item.value === value ? "selected" : ""} key={item.value} onClick={() => { onValueChange(item.value); dropdown.setOpen(false) }}>{optionLabel(item)}</button>)}</div>, document.body)}
  </div>
}
