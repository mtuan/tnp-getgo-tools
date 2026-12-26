import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Check, FolderOpen, ImagePlus, Search, SmilePlus, Type, X } from "lucide-react"
import { Select, type SelectOption } from "./Select"
import { MultiSelect } from "./MultiSelect"
import { MultiTagEditor } from "./MultiTagEditor"
import { SegmentedControl } from "./SegmentedControl"
import { Toggle } from "./Toggle"
import { Button } from "./Button"
import { Input } from "./Input"
import { IconBadgeSelect } from "./IconBadgeSelect"
import { QuizCodeEditor } from "../../features/quiz-editor/components/QuizCodeEditor"
import { encodeFourLetterIcon, FourLetterIcon, fourLetterIconColors, fourLetterIconThemeGrades, fourLetterIconThemes, parseFourLetterIcon, type FourLetterIconTheme } from "./FourLetterIcon"
import { isTextContentIconText, normalizeTextContentIconFlag, normalizeTextContentIconRegion } from "../domain/content-icon"
import { FormValidationContext } from "./form-validation-context"
import { AssetListField } from "./AssetListField"
import { FormImageControl } from "./FormImageControl"
import { FormFileControl } from "./FormFileControl"

export type { SelectOption } from "./Select"
export interface FieldRules {
  pattern?: RegExp | { value: RegExp; message: string }
  minLength?: number | { value: number; message: string }
  maxLength?: number | { value: number; message: string }
  validate?: (value: unknown, values: FormValues) => string | null
}

interface FieldBase {
  name: string
  label?: ReactNode
  helper?: ReactNode
  required?: boolean
  requiredMessage?: string
  readOnly?: boolean
  disabled?: boolean | ((values: FormValues) => boolean)
  when?: (values: FormValues) => boolean
  rules?: FieldRules
  width?: "compact"
}

export type FormField =
  | (FieldBase & { type: "text" | "email" | "password" | "url" | "tel" | "search" | "date" | "time"; placeholder?: string; autoComplete?: string; transformInput?: (value: string) => string })
  | (FieldBase & { type: "textarea"; placeholder?: string; rows?: number; autoCompact?: boolean; maxLines?: number })
  | (FieldBase & { type: "code"; path: string; language?: "typescript" | "json"; minHeight?: number })
  | (FieldBase & { type: "image"; accept?: string; maxBytes?: number; previewSrc?: string })
  | (FieldBase & { type: "file"; accept?: string; emptyLabel: string; browseLabel: string; onBrowse(): Promise<string | null>; resolveDroppedFile(file: File): Promise<string> | string; onError?(error: unknown): void })
  | (FieldBase & { type: "icon"; accept?: string; maxBytes?: number; previewSrc?: string; symbols?: string[] })
  | (FieldBase & { type: "number"; min?: number; max?: number; step?: number; placeholder?: string; presentation?: "default" | "row" })
  | (FieldBase & { type: "select"; options: SelectOption[]; placeholder?: string; presentation?: "auto" | "dropdown" | "segmented"; /** "row": label on the left, control on the right, like a toggle row. */ layout?: "default" | "row" })
  | (FieldBase & { type: "multi-select"; options: SelectOption[]; placeholder?: string })
  | (FieldBase & { type: "multi-tag"; placeholder?: string })
  | (FieldBase & { type: "asset-list"; manifestPath: string; suggestedName: string; itemLabel: string; addLabel: string })
  | (FieldBase & { type: "checkbox" })
  | (FieldBase & { type: "toggle"; presentation?: "default" | "row" })
  | (FieldBase & { type: "custom"; render: (context: { value: unknown; values: FormValues; disabled: boolean; onChange(value: unknown): void }) => ReactNode })

export type FormRow = FormField | FormField[]
/**
 * A group of rows. `section` adds a heading; `boxed` draws the rows in one bordered box with dividers (settings
 * toggles and dropdowns with the label on the left), as in the dynamic reset and question settings dialogs.
 */
export interface FormSection { section?: ReactNode; description?: ReactNode; boxed?: boolean; fields: FormRow[]; when?: (values: FormValues) => boolean }
export type FormSchema = FormRow | FormSection
export type FormValues = Record<string, unknown>
export type FormErrors = Record<string, string>

const isSection = (entry: FormSchema): entry is FormSection => !Array.isArray(entry) && "fields" in entry && Array.isArray(entry.fields)
const visible = (field: FormField, values: FormValues) => !field.when || field.when(values)

export function flattenSchema(schema: FormSchema[], values?: FormValues): FormField[] {
  const fields: FormField[] = []
  for (const entry of schema) {
    if (isSection(entry)) {
      if (values && entry.when && !entry.when(values)) continue
      for (const row of entry.fields) fields.push(...(Array.isArray(row) ? row : [row]))
    } else fields.push(...(Array.isArray(entry) ? entry : [entry]))
  }
  return values ? fields.filter(field => visible(field, values)) : fields
}

const ruleValue = <T,>(rule: T | { value: T; message: string }) => typeof rule === "object" && rule !== null && "value" in rule ? rule.value : rule
const ruleMessage = <T,>(rule: T | { value: T; message: string }, fallback: string) => typeof rule === "object" && rule !== null && "message" in rule ? rule.message : fallback

function SelectControl({ field, value, disabled, autoFocus, onChange }: { field: Extract<FormField, { type: "select" }>; value: unknown; disabled: boolean; autoFocus: boolean; onChange(value: string): void }) {
  const segmented = field.presentation === "segmented" || (field.presentation !== "dropdown" && field.options.length >= 2 && field.options.length <= 4)
  if (segmented) return <SegmentedControl value={String(value ?? "")} options={field.options} disabled={disabled} autoFocus={autoFocus} ariaLabel={String(field.label ?? field.name)} onValueChange={onChange} />
  return <Select value={String(value ?? "")} options={field.options} disabled={disabled} autoFocus={autoFocus} placeholder={field.placeholder} onValueChange={onChange} />
}

function MultiSelectControl({ field, value, disabled, autoFocus, onChange }: { field: Extract<FormField, { type: "multi-select" }>; value: unknown; disabled: boolean; autoFocus: boolean; onChange(value: string[]): void }) {
  const selected = Array.isArray(value) ? value.map(String) : []
  return <MultiSelect value={selected} options={field.options} disabled={disabled} autoFocus={autoFocus} ariaLabel={String(field.label ?? field.name)} placeholder={field.placeholder} onValueChange={onChange} />
}

function MultiTagControl({ field, value, disabled, autoFocus, onChange }: { field: Extract<FormField, { type: "multi-tag" }>; value: unknown; disabled: boolean; autoFocus: boolean; onChange(value: string[]): void }) {
  return <MultiTagEditor value={Array.isArray(value) ? value.map(String) : []} disabled={disabled} autoFocus={autoFocus} ariaLabel={String(field.label ?? field.name)} placeholder={field.placeholder} onValueChange={onChange} />
}

type IconSymbolItem = readonly [symbol: string, keywords: string]
const iconSymbolCategories: Array<{ name: string; items: IconSymbolItem[] }> = [
  { name: "Learning", items: [
    ["🔤", "alphabet letters abc language"], ["🔢", "digits numbers 123"], ["📚", "books reading library"], ["✏️", "pencil writing edit"], ["🎓", "graduation education school"], ["🧠", "brain thinking knowledge"], ["🧩", "puzzle learning game"], ["💡", "idea light learn"],
    ["📖", "open book reading"], ["📕", "red book textbook"], ["📘", "blue book textbook"], ["📗", "green book textbook"], ["📝", "memo note writing"], ["🖍️", "crayon drawing"], ["📐", "triangle ruler geometry"], ["📏", "ruler measure"],
    ["🏫", "school building education"], ["👩‍🏫", "teacher woman class"], ["👨‍🏫", "teacher man class"], ["🧑‍🎓", "student learner"], ["🔠", "uppercase capital letters"], ["🔡", "lowercase small letters"], ["🔣", "symbols characters"], ["🗒️", "notebook notes"],
  ] },
  { name: "Time & mathematics", items: [
    ["🕐", "clock time one"], ["⏰", "alarm clock time"], ["⏱️", "stopwatch timer speed"], ["🧮", "abacus mathematics calculate"], ["➕", "plus addition add"], ["➖", "minus subtraction"], ["✖️", "multiply multiplication times"], ["➗", "divide division"],
    ["🕘", "clock time nine"], ["🕛", "clock time twelve noon"], ["⌛", "hourglass time wait"], ["⏳", "hourglass running time"], ["🔟", "ten number digits"], ["💯", "hundred score number"], ["🟰", "equals equal mathematics"], ["♾️", "infinity mathematics"],
    ["📊", "chart graph statistics"], ["📈", "chart increasing graph"], ["📉", "chart decreasing graph"], ["🔺", "triangle geometry"], ["🔵", "circle geometry blue"], ["🟩", "square geometry green"], ["0️⃣", "zero number digit"], ["1️⃣", "one number digit"],
  ] },
  { name: "Awards & goals", items: [
    ["🏆", "trophy winner champion"], ["⭐", "star favorite reward"], ["🎯", "target goal focus"], ["🥇", "gold medal first"], ["🎖️", "medal award prize"], ["✅", "check complete correct"], ["🌟", "glowing star excellent"], ["🏅", "sports medal award"],
    ["🥈", "silver medal second"], ["🥉", "bronze medal third"], ["👑", "crown winner king queen"], ["💎", "diamond prize gem"], ["🎁", "gift present reward"], ["🎉", "celebration party success"], ["🎊", "confetti celebration"], ["🚩", "flag goal finish"],
    ["🏁", "finish flag goal race"], ["☑️", "checkbox checked done"], ["✔️", "check correct success"], ["💪", "strong effort achievement"], ["👏", "clap congratulations"], ["🙌", "celebrate success"], ["🔥", "fire streak excellent"], ["✨", "sparkles special achievement"],
  ] },
  { name: "Faces", items: [
    ["🙂", "smile happy friendly"], ["😀", "grin happy face"], ["😄", "laugh happy smile"], ["🤓", "student smart glasses"], ["🥳", "celebrate party face"], ["😎", "cool sunglasses face"], ["🤔", "thinking question face"], ["😊", "blush happy smile"],
    ["😁", "grin teeth happy"], ["😆", "laugh excited face"], ["😂", "laugh tears funny"], ["😍", "love heart eyes"], ["🤩", "star eyes amazed"], ["🥰", "love hearts happy"], ["😇", "angel good face"], ["🧐", "inspect monocle curious"],
    ["😮", "surprised wow face"], ["😴", "sleep tired face"], ["😢", "sad crying face"], ["😕", "confused face"], ["🙃", "upside down silly"], ["😉", "wink face"], ["🤗", "hug happy face"], ["🫡", "salute face"],
  ] },
  { name: "Activities & subjects", items: [
    ["🎨", "art colors palette"], ["🎵", "music song note"], ["⚽", "football soccer sport"], ["🚀", "rocket space science"], ["🌍", "earth geography world"], ["🔬", "microscope science biology"], ["💻", "computer technology coding"], ["🗣️", "language speaking voice"],
    ["🎹", "piano music instrument"], ["🎸", "guitar music instrument"], ["🎤", "microphone singing voice"], ["🎭", "theater drama acting"], ["🏀", "basketball sport"], ["🏈", "football american sport"], ["🎾", "tennis sport"], ["🏊", "swimming sport"],
    ["🧪", "test tube chemistry science"], ["🧬", "dna biology science"], ["⚗️", "laboratory chemistry science"], ["🪐", "planet space astronomy"], ["🌱", "plant nature biology"], ["🐾", "animal paw nature"], ["🗺️", "map geography travel"], ["🏛️", "history museum building"],
  ] },
]

function IconControl({ field, value, disabled, onChange }: { field: Extract<FormField, { type: "icon" }>; value: unknown; disabled: boolean; autoFocus: boolean; onChange(value: unknown): void }) {
  const [open, setOpen] = useState<"symbol" | "text" | null>(null)
  const [dragging, setDragging] = useState(false)
  const [search, setSearch] = useState("")
  const [textCode, setTextCode] = useState("")
  const [textTheme, setTextTheme] = useState<FourLetterIconTheme>("violet")
  const [textFlag, setTextFlag] = useState("")
  const [textRegion, setTextRegion] = useState("")
  const textBadges = { flag: textFlag, region: textRegion }
  const [popoverPosition, setPopoverPosition] = useState({ left: 8, width: 420, top: 0, bottom: 0, openUp: false })
  const inputRef = useRef<HTMLInputElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const source = typeof value === "string" ? value : ""
  const textIcon = parseFourLetterIcon(value)
  const isImage = source.startsWith("asset:") || source.startsWith("data:image/") || source.startsWith("http://") || source.startsWith("https://")
  const previewSource = source.startsWith("data:image/") || source.startsWith("http://") || source.startsWith("https://") ? source : field.previewSrc ?? ""
  const load = (file?: File) => {
    if (!file || !file.type.startsWith("image/") || (field.maxBytes && file.size > field.maxBytes)) return
    const reader = new FileReader()
    reader.onload = () => { onChange(String(reader.result ?? "")); setOpen(null) }
    reader.readAsDataURL(file)
  }
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const categories = (field.symbols
    ? [{ name: "Symbols", items: field.symbols.map(symbol => [symbol, symbol] as const) }]
    : iconSymbolCategories
  ).map(category => ({
    ...category,
    items: normalizedSearch
      ? category.items.filter(([symbol, keywords]) => symbol.includes(normalizedSearch) || keywords.includes(normalizedSearch) || category.name.toLocaleLowerCase().includes(normalizedSearch))
      : category.items.slice(0, 16),
  })).filter(category => category.items.length)
  // Layout effect: place the popover before the first paint, so it never shows at its default spot first.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = pickerRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(420, window.innerWidth - 16)
      const preferredHeight = open === "symbol" ? 440 : 360
      const openUp = window.innerHeight - rect.bottom < preferredHeight && rect.top > window.innerHeight - rect.bottom
      setPopoverPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        width,
        top: rect.bottom + 6,
        bottom: window.innerHeight - rect.top + 6,
        openUp,
      })
    }
    place()
    const close = () => { setOpen(null); setSearch("") }
    const pointerDown = (event: PointerEvent) => {
      // The flag/region dropdown renders its list outside the popover; it still belongs to it.
      const insideBadgeMenu = event.target instanceof Element && Boolean(event.target.closest(".icon-badge-menu"))
      if (!insideBadgeMenu && !pickerRef.current?.contains(event.target as Node) && !popoverRef.current?.contains(event.target as Node)) close()
    }
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) close()
    }
    document.addEventListener("pointerdown", pointerDown)
    window.addEventListener("keydown", keyDown)
    window.addEventListener("resize", place)
    document.addEventListener("scroll", place, true)
    return () => {
      document.removeEventListener("pointerdown", pointerDown)
      window.removeEventListener("keydown", keyDown)
      window.removeEventListener("resize", place)
      document.removeEventListener("scroll", place, true)
    }
  }, [open])
  return <div ref={pickerRef} className={`schema-icon-picker ${dragging ? "dragging" : ""}`} tabIndex={0} role="group" aria-label={String(field.label ?? "Icon")}
    onDragEnter={event => { event.preventDefault(); if (!disabled) setDragging(true) }}
    onDragOver={event => { event.preventDefault(); if (!disabled) event.dataTransfer.dropEffect = "copy" }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
    onDrop={event => { event.preventDefault(); setDragging(false); if (!disabled) load(event.dataTransfer.files?.[0]) }}>
    <div className="schema-icon-value">
      <span className="schema-icon-preview">{isImage && previewSource ? <img src={previewSource} alt="" /> : textIcon ? <FourLetterIcon code={textIcon.code} theme={textIcon.theme} flag={textIcon.flag} region={textIcon.region} /> : source && !isImage ? source : <ImagePlus />}</span>
      <span>{textIcon ? `Text icon · ${[textIcon.code, textIcon.flag, textIcon.region].filter(Boolean).join(" · ")}` : source ? isImage ? source.startsWith("asset:") ? source.slice(6) : "Selected image" : source : "Select an image, symbol, or text icon"}</span>
    </div>
    <Button variant="icon" color="primary" icon={<FolderOpen />} title="Browse icon image" aria-label="Browse icon image" disabled={disabled} onClick={event => { event.stopPropagation(); inputRef.current?.click() }} />
    <Button variant="icon" color="neutral" icon={<SmilePlus />} title="Choose Unicode symbol" aria-label="Choose Unicode symbol" disabled={disabled} onClick={event => { event.stopPropagation(); setOpen(current => current === "symbol" ? null : "symbol") }} />
    <Button variant="icon" color="neutral" icon={<Type />} title="Use text icon" aria-label="Use text icon" disabled={disabled} onClick={event => { event.stopPropagation(); setTextCode(textIcon?.code ?? ""); setTextTheme(textIcon?.theme ?? "violet"); setTextFlag(textIcon?.flag ?? ""); setTextRegion(textIcon?.region ?? ""); setOpen(current => current === "text" ? null : "text") }} />
    {(source || textIcon) && <Button variant="icon" color="danger" icon={<X />} title="Remove icon" aria-label="Remove icon" disabled={disabled} onClick={() => onChange("")} />}
    <input ref={inputRef} type="file" accept={field.accept ?? "image/png,image/jpeg,image/webp,image/svg+xml"} hidden onChange={event => { load(event.target.files?.[0]); event.currentTarget.value = "" }} />
    {open === "symbol" && createPortal(<div ref={popoverRef} className="schema-icon-popover schema-icon-popover-portal" style={{ left: popoverPosition.left, width: popoverPosition.width, top: popoverPosition.openUp ? "auto" : popoverPosition.top, bottom: popoverPosition.openUp ? popoverPosition.bottom : "auto" }} role="dialog" aria-label="Choose icon symbol">
      <div className="schema-icon-popover-header">
        <div><strong>Choose a symbol</strong><Button variant="icon" icon={<X />} aria-label="Close symbol picker" title="Close" onClick={() => setOpen(null)} /></div>
        <Input className="schema-icon-search" leftIcon={<Search />} autoFocus type="search" aria-label="Search symbols" placeholder="Search symbols" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <div className="schema-icon-categories">{categories.length ? categories.map(category => <section key={category.name}><h4>{category.name}</h4><div className="schema-icon-symbols">{category.items.map(([symbol, keywords]) => <button type="button" className={source === symbol ? "selected" : ""} aria-label={`Use ${keywords}`} title={keywords} onClick={() => { onChange(symbol); setOpen(null); setSearch("") }} key={symbol}><span>{symbol}</span>{source === symbol && <Check />}</button>)}</div></section>) : <p className="schema-icon-empty">No matching symbols.</p>}</div>
    </div>, document.body)}
    {open === "text" && createPortal(<div ref={popoverRef} className="schema-icon-popover schema-icon-popover-portal schema-icon-text-popover" style={{ left: popoverPosition.left, width: popoverPosition.width, top: popoverPosition.openUp ? "auto" : popoverPosition.top, bottom: popoverPosition.openUp ? popoverPosition.bottom : "auto" }} role="dialog" aria-label="Create text icon">
      <div className="schema-icon-popover-header"><div><strong>Text icon</strong><Button variant="icon" icon={<X />} aria-label="Close text icon editor" title="Close" onClick={() => setOpen(null)} /></div></div>
      <div className="schema-icon-text-editor">
        <FourLetterIcon code={textCode || "ABCDEF"} theme={textTheme} flag={normalizeTextContentIconFlag(textFlag)} region={normalizeTextContentIconRegion(textRegion)} label="Text icon preview" className="schema-icon-text-preview" />
        <Input className="schema-icon-code-input" autoFocus aria-label="Icon text" placeholder="SEA-MO" value={textCode} onChange={event => { const cleaned = Array.from(event.target.value.toLocaleUpperCase().replace(/[\p{Z}\p{C}]/gu, "")).slice(0, 13).join(""); setTextCode(cleaned) }} onKeyDown={event => { if (event.key === "Enter" && isTextContentIconText(textCode)) { event.preventDefault(); onChange(encodeFourLetterIcon(textCode, textTheme, textBadges)); setOpen(null) } }} />
        <IconBadgeSelect value={textBadges} onChange={badges => { setTextFlag(badges.flag ?? ""); setTextRegion(badges.region ?? "") }} />
        <div className="schema-icon-color-field"><strong>Theme color</strong><div className="schema-icon-theme-picker" role="radiogroup" aria-label="Monogram theme color">{fourLetterIconThemes.map((theme, index) => { const grade = fourLetterIconThemeGrades[index]; const color = fourLetterIconColors[theme]; return <button type="button" role="radio" aria-checked={textTheme === theme} className={textTheme === theme ? "selected" : ""} style={{ "--monogram-border": color, "--monogram-from": color, "--monogram-to": color } as CSSProperties} aria-label={`${theme}: ${color}`} title={`${theme} · ${color}`} onClick={() => setTextTheme(theme)} key={theme}><span>{textTheme === theme ? <Check /> : grade}</span></button> })}</div></div>
        <p>Enter up to 12 letters, numbers, or symbols. Add one “-” to choose the row break; each row supports up to 6 characters.</p>
        <Button variant="solid" color="primary" disabled={!isTextContentIconText(textCode)} onClick={() => { onChange(encodeFourLetterIcon(textCode, textTheme, textBadges)); setOpen(null) }}>Use text icon</Button>
      </div>
    </div>, document.body)}
  </div>
}

function TextareaControl({ field, value, disabled, autoFocus, onChange }: {
  field: Extract<FormField, { type: "textarea" }>
  value: unknown
  disabled: boolean
  autoFocus: boolean
  onChange(value: string): void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const autoCompact = field.autoCompact ?? true
  const maxLines = field.maxLines ?? 3
  const resize = () => {
    const element = ref.current
    if (!element || !autoCompact) return
    element.style.height = "auto"
    const styles = window.getComputedStyle(element)
    const lineHeight = Number.parseFloat(styles.lineHeight) || Number.parseFloat(styles.fontSize) * 1.5
    const verticalChrome = Number.parseFloat(styles.paddingTop)
      + Number.parseFloat(styles.paddingBottom)
      + Number.parseFloat(styles.borderTopWidth)
      + Number.parseFloat(styles.borderBottomWidth)
    const maximum = lineHeight * Math.max(1, maxLines) + verticalChrome
    element.style.height = `${Math.min(element.scrollHeight, maximum)}px`
    element.style.overflowY = element.scrollHeight > maximum ? "auto" : "hidden"
  }
  useLayoutEffect(resize, [autoCompact, maxLines, value])
  useEffect(() => {
    if (!autoCompact) return
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  })
  return <textarea
    ref={ref}
    className={autoCompact ? "auto-compact" : undefined}
    name={field.name}
    aria-label={typeof field.label === "string" ? field.label : undefined}
    rows={autoCompact ? 1 : field.rows}
    placeholder={field.placeholder}
    value={String(value ?? "")}
    disabled={disabled}
    readOnly={field.readOnly}
    autoFocus={autoFocus}
    onChange={event => {
      onChange(event.target.value)
      window.requestAnimationFrame(resize)
    }}
  />
}

function CodeControl({ field, value, disabled, autoFocus, onChange }: {
  field: Extract<FormField, { type: "code" }>
  value: unknown
  disabled: boolean
  autoFocus: boolean
  onChange(value: string): void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  return <div ref={rootRef} className="schema-code-control" aria-disabled={disabled || undefined}>
    <QuizCodeEditor
      value={String(value ?? "")}
      path={field.path}
      language={field.language ?? "typescript"}
      autoHeight
      autoFocus={autoFocus}
      minHeight={field.minHeight ?? 120}
      readOnly={disabled || field.readOnly}
      onChange={onChange}
      onSave={() => rootRef.current?.closest("form")?.requestSubmit()}
    />
  </div>
}

export function validateSchema(schema: FormSchema[], values: FormValues): FormErrors {
  const errors: FormErrors = {}
  for (const field of flattenSchema(schema, values)) {
    if (typeof field.disabled === "function" ? field.disabled(values) : field.disabled) continue
    const value = values[field.name]
    const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)
    if (field.required && empty) { errors[field.name] = field.requiredMessage ?? `${String(field.label ?? field.name)} is required.`; continue }
    if (empty) continue
    if (field.rules?.pattern) {
      const pattern = ruleValue(field.rules.pattern); pattern.lastIndex = 0
      if (!pattern.test(String(value))) { errors[field.name] = ruleMessage(field.rules.pattern, `${String(field.label ?? field.name)} has an invalid format.`); continue }
    }
    if (field.rules?.minLength && String(value).length < ruleValue(field.rules.minLength)) { errors[field.name] = ruleMessage(field.rules.minLength, `${String(field.label ?? field.name)} is too short.`); continue }
    if (field.rules?.maxLength && String(value).length > ruleValue(field.rules.maxLength)) { errors[field.name] = ruleMessage(field.rules.maxLength, `${String(field.label ?? field.name)} is too long.`); continue }
    const customError = field.rules?.validate?.(value, values)
    if (customError) errors[field.name] = customError
  }
  return errors
}

export function FormControl({ field, values, onChange, autoFocus = false }: { field: FormField; values: FormValues; onChange(name: string, value: unknown): void; autoFocus?: boolean }) {
  const value = values[field.name]
  const disabled = typeof field.disabled === "function" ? field.disabled(values) : Boolean(field.disabled)
  if (field.type === "custom") return field.render({ value, values, disabled, onChange: next => onChange(field.name, next) })
  if (field.type === "toggle") return <div className="schema-toggle-control"><Toggle name={field.name} ariaLabel={String(field.label ?? field.name)} checked={Boolean(value)} disabled={disabled} autoFocus={autoFocus} onCheckedChange={checked => onChange(field.name, checked)} /></div>
  if (field.type === "checkbox") return <label className="schema-checkbox"><input name={field.name} type="checkbox" checked={Boolean(value)} disabled={disabled} autoFocus={autoFocus} onChange={event => onChange(field.name, event.target.checked)} /><span>{field.label}</span></label>
  if (field.type === "textarea") return <TextareaControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "code") return <CodeControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "image") return <FormImageControl value={value} disabled={disabled} autoFocus={autoFocus} accept={field.accept} maxBytes={field.maxBytes} previewSrc={field.previewSrc} onChange={next => onChange(field.name, next)} />
  if (field.type === "file") return <FormFileControl value={value} disabled={disabled} autoFocus={autoFocus} emptyLabel={field.emptyLabel} browseLabel={field.browseLabel} onBrowse={field.onBrowse} resolveDroppedFile={field.resolveDroppedFile} onError={field.onError} onChange={next => onChange(field.name, next)} />
  if (field.type === "icon") return <IconControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "select") return <SelectControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "multi-select") return <MultiSelectControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "multi-tag") return <MultiTagControl field={field} value={value} disabled={disabled} autoFocus={autoFocus} onChange={next => onChange(field.name, next)} />
  if (field.type === "asset-list") return <AssetListField value={value} manifestPath={field.manifestPath} suggestedName={field.suggestedName} itemLabel={field.itemLabel} addLabel={field.addLabel} disabled={disabled} onChange={next => onChange(field.name, next)} />
  if (field.type === "number") {
    const numericValue = typeof value === "number" ? value : Number(value)
    return <input name={field.name} type="number" aria-label={typeof field.label === "string" ? field.label : undefined} min={field.min} max={field.max} step={field.step} placeholder={field.placeholder} value={value === undefined || value === null || value === "" || !Number.isFinite(numericValue) ? "" : numericValue} disabled={disabled} readOnly={field.readOnly} autoFocus={autoFocus} onChange={event => onChange(field.name, event.target.value === "" ? undefined : Number(event.target.value))} />
  }
  return <input name={field.name} type={field.type} autoComplete={field.autoComplete} placeholder={field.placeholder} value={String(value ?? "")} disabled={disabled} readOnly={field.readOnly} autoFocus={autoFocus} onChange={event => onChange(field.name, field.transformInput?.(event.target.value) ?? event.target.value)} />
}

function Field({ field, values, errors, onChange, autoFocus }: { field: FormField; values: FormValues; errors: FormErrors; onChange(name: string, value: unknown): void; autoFocus: boolean }) {
  if (((field.type === "toggle" || field.type === "number") && field.presentation === "row") || (field.type === "select" && field.layout === "row")) return <div className={`schema-field schema-setting-row ${field.type === "toggle" ? "schema-toggle-row" : field.type === "select" ? "schema-select-row" : "schema-number-row"} ${errors[field.name] ? "invalid" : ""}`}>
    <div><label>{field.label}{field.required && <b>*</b>}</label>{errors[field.name] ? <small className="field-error">{errors[field.name]}</small> : field.helper ? <small>{field.helper}</small> : null}</div>
    <FormControl field={field} values={values} onChange={onChange} autoFocus={autoFocus} />
  </div>
  const inlineLabel = field.type === "checkbox"
  return <div className={`schema-field ${errors[field.name] ? "invalid" : ""}`}>
    {!inlineLabel && field.label && <label>{field.label}{field.required && <b>*</b>}</label>}
    <FormControl field={field} values={values} onChange={onChange} autoFocus={autoFocus} />
    {errors[field.name] ? <small className="field-error">{errors[field.name]}</small> : field.helper ? <small>{field.helper}</small> : null}
  </div>
}

export function Form({ fields, values, errors = {}, onChange, autoFocus = true, autoSelectSingleOption = true }: { fields: FormSchema[]; values: FormValues; errors?: FormErrors; onChange(name: string, value: unknown): void; autoFocus?: boolean; autoSelectSingleOption?: boolean }) {
  const formRootRef = useRef<HTMLDivElement>(null)
  const validationRegistry = useContext(FormValidationContext)
  const [automaticErrors, setAutomaticErrors] = useState<FormErrors>({})
  const displayedErrors = { ...automaticErrors, ...errors }
  useLayoutEffect(() => validationRegistry?.register(() => {
    const next = validateSchema(fields, values)
    setAutomaticErrors(next)
    return Object.keys(next).length === 0
  }), [fields, validationRegistry, values])
  useEffect(() => {
    const parentForm = formRootRef.current?.closest("form")
    if (!parentForm) return
    const focusFirstError = () => window.requestAnimationFrame(() => {
      const control = formRootRef.current?.querySelector<HTMLElement>(".schema-field.invalid input:not([disabled]), .schema-field.invalid textarea:not([disabled]), .schema-field.invalid select:not([disabled]), .schema-field.invalid button:not([disabled]), .schema-field.invalid [tabindex]:not([tabindex='-1'])")
      if (!control) return
      control.focus({ preventScroll: true })
      control.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" })
    })
    parentForm.addEventListener("submit", focusFirstError)
    return () => parentForm.removeEventListener("submit", focusFirstError)
  }, [])
  useEffect(() => {
    if (!autoSelectSingleOption) return
    for (const field of flattenSchema(fields, values)) {
      if (field.type !== "select" || !field.required || field.options.length !== 1) continue
      const disabled = typeof field.disabled === "function" ? field.disabled(values) : field.disabled
      const current = values[field.name]
      if (!disabled && (current === undefined || current === null || current === "")) onChange(field.name, field.options[0].value)
    }
  }, [autoSelectSingleOption, fields, onChange, values])
  let focused = false
  const renderField = (field: FormField) => {
    if (!visible(field, values)) return null
    const shouldFocus = autoFocus && !focused && !field.readOnly && !(typeof field.disabled === "function" ? field.disabled(values) : field.disabled)
    if (shouldFocus) focused = true
    return <Field key={field.name} field={field} values={values} errors={displayedErrors} onChange={(name, value) => {
      setAutomaticErrors(current => { const next = { ...current }; delete next[name]; return next })
      onChange(name, value)
    }} autoFocus={shouldFocus} />
  }
  const renderRow = (row: FormRow, key: string) => {
    const rowFields = (Array.isArray(row) ? row : [row]).filter(field => visible(field, values))
    if (!rowFields.length) return null
    const rowClass = rowFields.length === 1
      ? "schema-row single"
      : `schema-row${rowFields.length === 3 ? " three" : ""}${rowFields.length === 2 && rowFields[0].width === "compact" ? " compact-first" : ""}`
    return <div className={rowClass} key={key}>{rowFields.map(renderField)}</div>
  }
  return <div className="schema-form" ref={formRootRef}>{fields.map((entry, index) => isSection(entry)
    ? (!entry.when || entry.when(values)) && <section className={`schema-section${entry.boxed ? " is-boxed" : ""}`} key={index}>
      {(entry.section || entry.description) && <header>{entry.section && <h3>{entry.section}</h3>}{entry.description && <p>{entry.description}</p>}</header>}
      {entry.boxed
        ? <div className="schema-row-group">{entry.fields.map((row, rowIndex) => renderRow(row, `${index}-${rowIndex}`))}</div>
        : entry.fields.map((row, rowIndex) => renderRow(row, `${index}-${rowIndex}`))}
    </section>
    : renderRow(entry, String(index)))}</div>
}
