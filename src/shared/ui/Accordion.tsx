import { createContext, useContext, useId, useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { readPreference, writePreference } from "./preferences"

type AccordionGroupValue = {
  expandedId: string | null
  setExpandedId(id: string | null): void
}

const AccordionGroupContext = createContext<AccordionGroupValue | null>(null)

export function AccordionGroup({ defaultExpanded = null, preferenceKey, children }: { defaultExpanded?: string | null; preferenceKey?: string; children: ReactNode }) {
  const [expandedId, setExpandedIdState] = useState<string | null>(() => preferenceKey ? readPreference(preferenceKey, defaultExpanded) : defaultExpanded)
  const setExpandedId = (value: string | null) => {
    setExpandedIdState(value)
    if (preferenceKey) writePreference(preferenceKey, value)
  }
  return <AccordionGroupContext.Provider value={{ expandedId, setExpandedId }}>{children}</AccordionGroupContext.Provider>
}

export interface AccordionSectionProps {
  title: ReactNode
  description?: ReactNode
  expanded: boolean
  onExpandedChange?(expanded: boolean): void
  actions?: ReactNode
  actionsAlwaysVisible?: boolean
  children: ReactNode
  className?: string
  variant?: "panel" | "inline"
  collapsible?: boolean
  groupId?: string
  preferenceKey?: string
}

/** Controlled, accessible disclosure section with an optional action area. */
export function AccordionSection({ title, description, expanded, onExpandedChange, actions, actionsAlwaysVisible = false, children, className = "", variant = "panel", collapsible = true, groupId, preferenceKey }: AccordionSectionProps) {
  const contentId = useId()
  const group = useContext(AccordionGroupContext)
  const grouped = Boolean(group && groupId)
  const [preferredExpanded, setPreferredExpanded] = useState(() => preferenceKey ? readPreference(preferenceKey, expanded) : expanded)
  const isExpanded = collapsible ? (grouped ? group?.expandedId === groupId : preferenceKey ? preferredExpanded : expanded) : true
  const setExpanded = (open: boolean) => {
    if (grouped) group?.setExpandedId(open ? groupId ?? null : null)
    if (preferenceKey) { setPreferredExpanded(open); writePreference(preferenceKey, open) }
    onExpandedChange?.(open)
  }
  return <section className={`ui-accordion ui-accordion-${variant} ${isExpanded ? "open" : ""} ${collapsible ? "" : "ui-accordion-static"} ${className}`.trim()}>
    <div className="ui-accordion-header">
      {collapsible ? <button type="button" className="ui-accordion-toggle" aria-expanded={isExpanded} aria-controls={contentId} onClick={() => setExpanded(!isExpanded)}>
        <ChevronDown aria-hidden="true" />
        <span><strong>{title}</strong>{description && <small>{description}</small>}</span>
      </button> : <div className="ui-accordion-toggle ui-accordion-static-heading"><span><strong>{title}</strong>{description && <small>{description}</small>}</span></div>}
      {(isExpanded || actionsAlwaysVisible) && actions && <div className="ui-accordion-actions">{actions}</div>}
    </div>
    <div className="ui-accordion-region" aria-hidden={!isExpanded} inert={!isExpanded}>
      <div className="ui-accordion-region-inner"><div className="ui-accordion-content" id={contentId}>{children}</div></div>
    </div>
  </section>
}
