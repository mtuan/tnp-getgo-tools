import { Check, ChevronDown, Plus } from "lucide-react"
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { createPortal } from "react-dom"
import { Input } from "./Input"
import { useSelectDropdown, type SelectOption } from "./Select"

/**
 * A Select that ends with a "custom" item: choosing it turns the item into a text box, and Enter takes the typed
 * value (when `allowCustom` accepts it), reported with `custom: true` so the caller can keep it for next time. The
 * value need not be one of the options; it is then shown as it is.
 */
export function ComboSelect({ value, options, onValueChange, placeholder = "Select…", customLabel, customPlaceholder, allowCustom = () => true,
  disabled = false, readOnly = false, className, ariaLabel, title }: {
  value?: string
  options: SelectOption[]
  onValueChange(value: string, custom: boolean): void
  placeholder?: string
  /** The last item, which opens the text box ("Other value…"). */
  customLabel: string
  /** The text box's placeholder and accessible name. */
  customPlaceholder: string
  /** Whether typed text (trimmed) may be taken as the value. */
  allowCustom?(text: string): boolean
  /** Can't be clicked. */
  disabled?: boolean
  /** Opens to show the values, but none can be chosen or typed. */
  readOnly?: boolean
  className?: string
  ariaLabel?: string
  title?: string
}) {
  const dropdown = useSelectDropdown()
  const menuId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState("")
  useEffect(() => { if (!dropdown.open) { setTyping(false); setText("") } }, [dropdown.open])
  useEffect(() => {
    if (!typing) return
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [typing])
  const selected = options.find(option => option.value === value)
  const typed = text.trim()
  const valid = Boolean(typed) && allowCustom(typed)
  const choose = (next: string, custom: boolean) => { onValueChange(next, custom); dropdown.close(true) }
  const inputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Typing belongs to the box; Enter takes the value, Escape goes back to the list.
    event.stopPropagation()
    if (event.key === "Escape") { event.preventDefault(); setTyping(false); setText(""); dropdown.focusItem("last") }
    if (event.key === "Enter") {
      event.preventDefault()
      if (!valid) return
      // A typed name of an option already there ("Đề", "paper") picks that option.
      const existing = options.find(option => [option.value, typeof option.label === "string" ? option.label : ""]
        .some(name => name.toLocaleLowerCase() === typed.toLocaleLowerCase()))
      choose(existing?.value ?? typed, !existing)
    }
  }
  return <div className={["schema-select", "ui-combo-select", dropdown.open && "open", dropdown.openUp && "open-up", className].filter(Boolean).join(" ")} ref={dropdown.ref}>
    <button ref={dropdown.triggerRef} type="button" role="combobox" title={title} aria-label={ariaLabel} disabled={disabled} aria-haspopup="listbox" aria-controls={menuId}
      aria-expanded={dropdown.open} onKeyDown={dropdown.onTriggerKeyDown} onClick={() => dropdown.setOpen(current => !current)}>
      <span className={selected || value ? "" : "placeholder"}>{selected?.label ?? (value || placeholder)}</span><ChevronDown />
    </button>
    {dropdown.open && createPortal(<div id={menuId} ref={dropdown.menuRef} className={`schema-select-menu schema-select-portal ui-combo-select-menu${readOnly ? " is-readonly" : ""}`} role="listbox" aria-readonly={readOnly || undefined}
      style={{ left: dropdown.position.menuLeft, minWidth: Math.max(dropdown.position.width, 200), top: dropdown.openUp ? "auto" : dropdown.position.top, bottom: dropdown.openUp ? dropdown.position.bottom : "auto" }}
      onKeyDown={dropdown.onMenuKeyDown}>
      {options.map(option => <button type="button" role="option" aria-selected={option.value === value} tabIndex={-1} className={option.value === value ? "selected" : ""}
        aria-disabled={readOnly || undefined} onClick={() => readOnly ? dropdown.close(true) : choose(option.value, false)} key={option.value}><span>{option.label}</span>{option.value === value && <Check />}</button>)}
      {readOnly ? null : typing
        ? <div className="ui-combo-select-custom-input"><Input ref={inputRef} aria-label={customPlaceholder} placeholder={customPlaceholder} value={text}
          aria-invalid={Boolean(typed) && !valid} onChange={event => setText(event.target.value)} onKeyDown={inputKeyDown} /></div>
        : <button type="button" role="option" aria-selected={false} tabIndex={-1} className="ui-combo-select-custom" onClick={() => setTyping(true)}>
          <span>{customLabel}</span><Plus /></button>}
    </div>, document.body)}
  </div>
}
