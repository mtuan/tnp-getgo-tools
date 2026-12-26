import type { ReactNode } from "react"
import { Breadcrumbs, type BreadcrumbItem } from "./Breadcrumbs"

export interface PageHeaderProps {
  eyebrow?: ReactNode
  title: ReactNode
  /** Pages outside v2 only. On v2 routes the crumbs come from the route; a page names them with `crumbLabels`. */
  breadcrumbs?: BreadcrumbItem[]
  /** v2: labels for the route's crumbs this page has loaded content for, keyed by the crumb's route (any form). */
  crumbLabels?: Record<string, ReactNode>
  leading?: ReactNode
  titleAction?: ReactNode
  navigation?: ReactNode
  actions?: ReactNode
  className?: string
}

/** The page header markup, used in place by PageHeader and in the shell's top bar by the route header. */
export function PageHeaderView({ eyebrow, title, breadcrumbs, crumbLabels: _crumbLabels, leading, titleAction, navigation, actions, className = "" }: PageHeaderProps) {
  return <header className={`ui-page-header ${className}`.trim()}>
    <div className="ui-page-header-main">
      {leading}
      <div className="ui-page-header-copy">
        {eyebrow && <span className="ui-page-header-eyebrow">{eyebrow}</span>}
        <div className="ui-page-header-title">{breadcrumbs?.length ? <><Breadcrumbs items={[...breadcrumbs, { label: title }]} /><h1 className="visually-hidden">{title}</h1></> : <h1>{title}</h1>}{titleAction}</div>
      </div>
    </div>
    {/* The actions slot is always there (hidden while empty): a page's own parts can put actions in it with a portal. */}
    <div className="ui-page-header-controls"><div className="ui-page-header-actions">{actions}</div>{navigation && <div className="ui-page-header-navigation">{navigation}</div>}</div>
  </header>
}
