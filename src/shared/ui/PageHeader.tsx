import { useLayoutEffect } from "react"
import { useRouteHeaderPortal } from "./RouteHeaderPortal"
import { PageHeaderView, type PageHeaderProps } from "./PageHeaderView"

export type { PageHeaderProps } from "./PageHeaderView"

/**
 * A page's header. On v2 routes it renders nothing itself: it hands its title, crumbs and actions to the shell's
 * single route header in the top bar, and takes them back when the page unmounts so that header falls back to
 * the next route's trail at once.
 */
export function PageHeader(props: PageHeaderProps) {
  const { enabled, registerHeader } = useRouteHeaderPortal()
  const { className: _className, ...data } = props
  useLayoutEffect(() => {
    if (enabled) registerHeader(data)
  })
  useLayoutEffect(() => () => registerHeader(null), [registerHeader])
  if (!enabled) return <PageHeaderView {...props} />
  return null
}
