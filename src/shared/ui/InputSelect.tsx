import { Check, ChevronDown } from "lucide-react"
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, type InputHTMLAttributes } from "react"
import { createPortal } from "react-dom"
import { Input } from "./Input"
import { useSelectDropdown, type SelectOption } from "./Select"

export interface InputSelectProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: string
  options: SelectOption[]
  /** Gets every typed text, and the value picked in the list with `chosen: true`. */
  onValueChange(value: string, chosen: boolean): void
  /** The option marked in the list, when it is not simply the text ("5" typed for "05"). */
  selected?: string
  /** The arrow button's accessible name. */
  listLabel: string
}

/**
 * A text box to type in, with an arrow that opens a list of every value: one box, one border. The list never limits or
 * filters what is typed. For a list that ends with a custom value, use ComboSelect.
 */
export const InputSelect = forwardRef<HTMLInputElement, InputSelectProps>(function InputSelect({ value, options, onValueChange, selected = value,
  listLabel, disabled = false, className, onKeyDown, onBlur, ...props }, ref) {
  const dropdown = useSelectDropdown()
  const menuId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => inputRef.current!, [])
  const { open, menuRef } = dropdown
  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() =>
      menuRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.scrollIntoView({ block: "nearest" }))
    return () => window.cancelAnimationFrame(frame)
  }, [open, menuRef])
  const choose = (next: string) => {
    dropdown.close()
    // Before the change, so its handler can move on to another box.
    inputRef.current?.focus()
    onValueChange(next, true)
  }
  return <div ref={dropdown.ref} className={["ui-input-select", open && "open", className].filter(Boolean).join(" ")}>
    <Input {...props} ref={inputRef} value={value} disabled={disabled} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={menuId}
      onChange={event => onValueChange(event.target.value, false)}
      onKeyDown={event => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); dropdown.close(); return }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault()
          dropdown.setOpen(true)
          dropdown.focusItem("selected")
          return
        }
        onKeyDown?.(event)
      }}
      onBlur={event => {
        const to = event.relatedTarget
        if (to && !dropdown.ref.current?.contains(to) && !menuRef.current?.contains(to)) dropdown.close()
        onBlur?.(event)
      }} />
    {/* The keyboard opens the list with the arrow keys, and focus stays in the text box. */}
    <button ref={dropdown.triggerRef} type="button" className="ui-input-select-arrow" tabIndex={-1} disabled={disabled} aria-label={listLabel}
      aria-expanded={open} onMouseDown={event => event.preventDefault()}
      onClick={() => { inputRef.current?.focus(); dropdown.setOpen(current => !current) }}><ChevronDown /></button>
    {open && createPortal(<div id={menuId} ref={menuRef} className="schema-select-menu schema-select-portal select-menu-color-normal" role="listbox" aria-label={listLabel}
      style={{ left: dropdown.position.menuLeft, minWidth: dropdown.position.width, top: dropdown.openUp ? "auto" : dropdown.position.top, bottom: dropdown.openUp ? dropdown.position.bottom : "auto" }}
      onKeyDown={event => {
        if (event.key !== "Escape") { dropdown.onMenuKeyDown(event); return }
        event.preventDefault()
        event.stopPropagation()
        dropdown.close()
        inputRef.current?.focus()
      }}>
      {options.map(option => <button type="button" role="option" aria-selected={option.value === selected} tabIndex={-1} className={option.value === selected ? "selected" : ""}
        onClick={() => choose(option.value)} key={option.value}><span>{option.label}</span>{option.value === selected && <Check />}</button>)}
    </div>, document.body)}
  </div>
})
