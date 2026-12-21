import { Check, ChevronDown, PenLine, Search } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { normalizeTextContentIconRegion } from "../domain/content-icon"
import { contentIconFlagCodes, contentIconFlagUrl } from "./content-icon-flags"
import { Input } from "./Input"
import { useSelectDropdown } from "./Select"

export interface IconBadgeValue {
  flag?: string
  region?: string
}

interface BadgeOption {
  key: string
  label: string
  /** Extra words the search matches, such as the country code. */
  keywords: string
  group: "none" | "region" | "country" | "custom"
  value: IconBadgeValue
  icon: ReactNode
}

/** Regions offered ready-made; each is a flag, a label, or both. */
const presetRegions: Array<{ key: string; label: string; value: IconBadgeValue; emoji?: string }> = [
  { key: "region:international", label: "International", value: { region: "Inter" }, emoji: "🌐" },
  { key: "region:euro", label: "Euro", value: { flag: "EU", region: "Euro" } },
  { key: "region:asia", label: "Asia", value: { region: "Asia" }, emoji: "🌏" },
  { key: "region:africa", label: "Africa", value: { region: "Africa" }, emoji: "🌍" },
]

const regionNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "region" }) : null

function FlagIcon({ code }: { code: string }) {
  const url = contentIconFlagUrl(code)
  return url ? <img className="icon-badge-flag" src={url} alt="" draggable={false} /> : <span className="icon-badge-emoji">🏳️</span>
}

const sameBadge = (left: IconBadgeValue, right: IconBadgeValue) => (left.flag ?? "") === (right.flag ?? "") && (left.region ?? "") === (right.region ?? "")

/** Which option a stored flag and region correspond to. */
function selectedKey(value: IconBadgeValue): string {
  if (!value.flag && !value.region) return "none"
  const preset = presetRegions.find(region => sameBadge(region.value, value))
  if (preset) return preset.key
  if (value.flag && !value.region) return `country:${value.flag}`
  return "custom"
}

/**
 * One searchable dropdown for a text icon's badge: no badge, a preset region,
 * any country (shown with its flag), or custom text that may include emoji.
 */
export function IconBadgeSelect({ value, onChange }: { value: IconBadgeValue; onChange(value: IconBadgeValue): void }) {
  const dropdown = useSelectDropdown()
  const menuId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState("")
  const [customMode, setCustomMode] = useState(() => selectedKey(value) === "custom")
  const [customText, setCustomText] = useState(() => selectedKey(value) === "custom" ? value.region ?? "" : "")
  const options = useMemo<BadgeOption[]>(() => [
    { key: "none", label: "No flag or region", keywords: "none", group: "none", value: {}, icon: <span className="icon-badge-emoji icon-badge-none">–</span> },
    ...presetRegions.map(region => ({
      key: region.key,
      label: region.label,
      keywords: `${region.value.region ?? ""} ${region.value.flag ?? ""}`,
      group: "region" as const,
      value: region.value,
      icon: region.value.flag ? <FlagIcon code={region.value.flag} /> : <span className="icon-badge-emoji">{region.emoji}</span>,
    })),
    ...contentIconFlagCodes()
      .map(code => ({ code, name: regionNames?.of(code) ?? code }))
      .filter(({ code, name }) => name !== code && code !== "EU")
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(({ code, name }) => ({ key: `country:${code}`, label: name, keywords: code, group: "country" as const, value: { flag: code }, icon: <FlagIcon code={code} /> })),
    { key: "custom", label: "Custom text…", keywords: "custom text emoji", group: "custom", value: {}, icon: <PenLine className="icon-badge-custom" /> },
  ], [])
  const currentKey = customMode ? "custom" : selectedKey(value)
  const current = options.find(option => option.key === currentKey)
  const query = search.trim().toLocaleLowerCase()
  const visible = query
    ? options.filter(option => option.label.toLocaleLowerCase().includes(query) || option.keywords.toLocaleLowerCase().split(/\s+/).includes(query) || option.group === "custom")
    : options

  useEffect(() => {
    if (!dropdown.open) { setSearch(""); return }
    const frame = window.requestAnimationFrame(() => {
      searchRef.current?.focus()
      dropdown.menuRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [dropdown.open, dropdown.menuRef])

  const choose = (option: BadgeOption) => {
    if (option.key === "custom") {
      setCustomMode(true)
      setCustomText(current?.key === "custom" ? customText : "")
      onChange({})
    } else {
      setCustomMode(false)
      onChange(option.value)
    }
    dropdown.close(true)
  }
  const searchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Typing belongs to the search box; only arrows and Enter reach the list.
    event.stopPropagation()
    if (event.key === "Escape") { event.preventDefault(); dropdown.close(true) }
    if (event.key === "ArrowDown") { event.preventDefault(); dropdown.focusItem("first") }
    if (event.key === "Enter") {
      event.preventDefault()
      const first = visible[0]
      if (first) choose(first)
    }
  }
  let lastGroup = ""

  return <div className="icon-badge-select">
    <div className={["schema-select", dropdown.open && "open", dropdown.openUp && "open-up"].filter(Boolean).join(" ")} ref={dropdown.ref}>
      <button ref={dropdown.triggerRef} type="button" role="combobox" aria-label="Flag or region" aria-haspopup="listbox" aria-controls={menuId} aria-expanded={dropdown.open} onKeyDown={dropdown.onTriggerKeyDown} onClick={() => dropdown.setOpen(open => !open)}>
        <span className="icon-badge-option">{current?.icon}<span>{current?.label}</span></span><ChevronDown />
      </button>
      {dropdown.open && createPortal(<div id={menuId} ref={dropdown.menuRef} className="schema-select-menu schema-select-portal icon-badge-menu" style={{ left: dropdown.position.menuLeft, width: Math.max(dropdown.position.width, 260), top: dropdown.openUp ? "auto" : dropdown.position.top, bottom: dropdown.openUp ? dropdown.position.bottom : "auto" }} role="listbox" onKeyDown={dropdown.onMenuKeyDown}>
        <div className="icon-badge-search"><Input ref={searchRef} leftIcon={<Search />} type="search" aria-label="Search countries and regions" placeholder="Search countries and regions" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={searchKeyDown} /></div>
        {visible.map(option => {
          const heading = option.group !== lastGroup && (option.group === "region" || option.group === "country") ? option.group === "region" ? "Regions" : "Countries" : null
          lastGroup = option.group
          return [
            heading && <h5 className="icon-badge-heading" key={`${option.group}-heading`}>{heading}</h5>,
            <button type="button" role="option" aria-selected={option.key === currentKey} tabIndex={-1} className={option.key === currentKey ? "selected" : ""} onClick={() => choose(option)} key={option.key}>
              <span className="icon-badge-option">{option.icon}<span>{option.label}</span>{option.group === "country" && <small>{option.keywords}</small>}</span>{option.key === currentKey && <Check />}
            </button>,
          ]
        })}
      </div>, document.body)}
    </div>
    {customMode && <Input className="icon-badge-custom-input" autoFocus aria-label="Custom region text" placeholder="Text or emoji, up to 6" value={customText} onChange={event => {
      const text = Array.from(event.target.value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, "")).slice(0, 12).join("")
      setCustomText(text)
      onChange({ region: normalizeTextContentIconRegion(text) })
    }} />}
  </div>
}
