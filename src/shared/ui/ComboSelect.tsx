import { Check, ChevronDown, Plus, Search } from "lucide-react"
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { createPortal } from "react-dom"
import { Input } from "./Input"
import { useSelectDropdown, type SelectOption } from "./Select"

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLocaleLowerCase()

/**
 * A Select whose menu starts with a box to type in: it narrows the options, and Enter takes the first match or, when
 * none matches and `allowCustom` accepts it, the typed text itself (shown as "Use “…”"). The value need not be one
 * of the options; it is then shown as it is.
 */
export function ComboSelect({ value, options, onValueChange, placeholder = "Select…", searchPlaceholder, customLabel, allowCustom = () => true,
  disabled = false, className, ariaLabel, title }: {
  value?: string
  options: SelectOption[]
  onValueChange(value: string): void
  placeholder?: string
  /** The type-in box's placeholder and accessible name. */
  searchPlaceholder: string
  /** The menu item that takes the typed text: `Use "{text}"`. */
  customLabel(text: string): string
  /** Whether typed text (trimmed) may be taken as the value. */
  allowCustom?(text: string): boolean
  disabled?: boolean
  className?: string
  ariaLabel?: string
  title?: string
}) {
  const dropdown = useSelectDropdown()
  const menuId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState("")
  useEffect(() => {
    if (!dropdown.open) return
    setSearch("")
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [dropdown.open])
  const selected = options.find(option => option.value === value)
  const typed = search.trim()
  const visible = typed ? options.filter(option => plain(`${typeof option.label === "string" ? option.label : ""} ${option.value}`).includes(plain(typed))) : options
  const custom = typed && allowCustom(typed) && !options.some(option => plain(option.value) === plain(typed)) ? typed : ""
  const choose = (next: string) => { onValueChange(next); dropdown.close(true) }
  const searchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Typing belongs to the box; only arrows, Enter and Escape reach the list.
    event.stopPropagation()
    if (event.key === "Escape") { event.preventDefault(); dropdown.close(true) }
    if (event.key === "ArrowDown") { event.preventDefault(); dropdown.focusItem("first") }
    if (event.key === "Enter") {
      event.preventDefault()
      if (visible[0]) choose(visible[0].value)
      else if (custom) choose(custom)
    }
  }
  return <div className={["schema-select", "ui-combo-select", dropdown.open && "open", dropdown.openUp && "open-up", className].filter(Boolean).join(" ")} ref={dropdown.ref}>
    <button ref={dropdown.triggerRef} type="button" role="combobox" title={title} aria-label={ariaLabel} disabled={disabled} aria-haspopup="listbox" aria-controls={menuId}
      aria-expanded={dropdown.open} onKeyDown={dropdown.onTriggerKeyDown} onClick={() => dropdown.setOpen(current => !current)}>
      <span className={selected || value ? "" : "placeholder"}>{selected?.label ?? (value || placeholder)}</span><ChevronDown />
    </button>
    {dropdown.open && createPortal(<div id={menuId} ref={dropdown.menuRef} className="schema-select-menu schema-select-portal ui-combo-select-menu" role="listbox"
      style={{ left: dropdown.position.menuLeft, minWidth: Math.max(dropdown.position.width, 200), top: dropdown.openUp ? "auto" : dropdown.position.top, bottom: dropdown.openUp ? dropdown.position.bottom : "auto" }}
      onKeyDown={dropdown.onMenuKeyDown}>
      <div className="ui-combo-select-search"><Input ref={searchRef} leftIcon={<Search />} type="search" aria-label={searchPlaceholder} placeholder={searchPlaceholder}
        value={search} onChange={event => setSearch(event.target.value)} onKeyDown={searchKeyDown} /></div>
      {visible.map(option => <button type="button" role="option" aria-selected={option.value === value} tabIndex={-1} className={option.value === value ? "selected" : ""}
        onClick={() => choose(option.value)} key={option.value}><span>{option.label}</span>{option.value === value && <Check />}</button>)}
      {custom && <button type="button" role="option" aria-selected={false} tabIndex={-1} className="ui-combo-select-custom" onClick={() => choose(custom)}>
        <span>{customLabel(custom)}</span><Plus /></button>}
    </div>, document.body)}
  </div>
}
