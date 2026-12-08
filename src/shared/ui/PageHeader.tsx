import { type ReactNode, useLayoutEffect } from "react"
import { Breadcrumbs, type BreadcrumbItem } from "./Breadcrumbs"
import { useRouteHeaderPortal } from "./RouteHeaderPortal"

export interface PageHeaderProps {
  eyebrow?: ReactNode
  title: ReactNode
  breadcrumbs?: BreadcrumbItem[]
  description?: ReactNode
  leading?: ReactNode
  titleAction?: ReactNode
  navigation?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({ eyebrow, title, breadcrumbs, description, leading, titleAction, navigation, actions, className = "" }: PageHeaderProps) {
  const routeHeader = useRouteHeaderPortal()
  const displayedBreadcrumbs = routeHeader.enabled
    ? [{ label: routeHeader.rootLabel, onClick: routeHeader.onRootClick }, ...(routeHeader.ancestors ?? []), ...(breadcrumbs ?? [])]
    : breadcrumbs
  const header = <header className={`ui-page-header${routeHeader.enabled ? " ui-route-header" : ""} ${className}`.trim()}>
    <div className="ui-page-header-main">
      {leading}
      <div className="ui-page-header-copy">
        {eyebrow && <span className="ui-page-header-eyebrow">{eyebrow}</span>}
        <div className="ui-page-header-title">{displayedBreadcrumbs?.length ? <><Breadcrumbs items={[...displayedBreadcrumbs, { label: title }]} /><h1 className="visually-hidden">{title}</h1></> : <h1>{title}</h1>}{titleAction}</div>
        <p className="ui-page-header-description" aria-hidden={description == null || description === "" ? true : undefined}>
          {description == null || description === "" ? "\u00a0" : description}
        </p>
      </div>
    </div>
    {(navigation || actions) && <div className="ui-page-header-controls">{actions && <div className="ui-page-header-actions">{actions}</div>}{navigation && <div className="ui-page-header-navigation">{navigation}</div>}</div>}
  </header>
  useLayoutEffect(() => {
    if (routeHeader.enabled) routeHeader.registerHeader(header)
  }, [header, routeHeader])
  if (!routeHeader.enabled) return header
  return null
}
