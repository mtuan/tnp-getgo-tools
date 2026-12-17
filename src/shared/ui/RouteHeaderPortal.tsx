import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { crumbKey, type V2RouteBreadcrumb } from "../domain/v2-route-breadcrumbs";
import { PageHeaderView, type PageHeaderProps } from "./PageHeaderView";
import { Skeleton } from "./Skeleton";

/**
 * The header a route shows in the shell's top bar. Its crumbs always come from the route (`v2RouteTrail`), the
 * same way on every page; a page only hands over its title, the labels of the crumbs it has loaded content for,
 * and its actions. Labels a page gave are remembered, so a level keeps its name on the pages below it.
 */
export type RouteHeaderData = Omit<PageHeaderProps, "className" | "breadcrumbs">;

type RouteHeaderPortalValue = {
  enabled: boolean;
  registerHeader(header: RouteHeaderData | null): void;
};

const RouteHeaderPortalContext = createContext<RouteHeaderPortalValue>({
  enabled: false,
  registerHeader: () => undefined,
});

export function RouteHeaderPortalProvider({ children, enabled, target, rootLabel = "GetGo Tools", defaultEyebrow, onRootClick, trail, onNavigate, loadingLabel }: {
  children: ReactNode;
  enabled: boolean;
  target: HTMLElement | null;
  rootLabel?: string;
  /** First-line label of the route header: the route's sidebar section ("Application" on the dashboard). */
  defaultEyebrow?: string;
  onRootClick: () => void;
  /** The route's whole trail, its last crumb being the page. */
  trail: V2RouteBreadcrumb[];
  onNavigate(route: string): void;
  loadingLabel: string;
}) {
  const [pageHeader, setPageHeader] = useState<RouteHeaderData | null>(null);
  const registerHeader = useCallback((next: RouteHeaderData | null) => setPageHeader(next), []);
  const value = useMemo(() => ({ enabled, registerHeader }), [enabled, registerHeader]);
  const known = useRef(new Map<string, string>());
  const named = new Map<string, ReactNode>();
  for (const [route, label] of Object.entries(pageHeader?.crumbLabels ?? {})) {
    if (label === undefined || label === null || label === "") continue;
    named.set(crumbKey(route), label);
    if (typeof label === "string") known.current.set(crumbKey(route), label);
  }
  const last = trail.at(-1);
  if (pageHeader && last && !last.fixed && typeof pageHeader.title === "string") known.current.set(last.key, pageHeader.title);
  const crumbs = trail.map((crumb, index) => {
    const isLast = index === trail.length - 1;
    const label = crumb.fixed ? crumb.label
      : (isLast && pageHeader ? pageHeader.title : undefined) ?? named.get(crumb.key) ?? known.current.get(crumb.key)
        ?? (crumb.loading && !pageHeader ? <Skeleton width="8em" label={loadingLabel} /> : crumb.label);
    return { label, onClick: crumb.route && !isLast ? () => onNavigate(crumb.route!) : undefined };
  });
  const { crumbLabels: _labels, title, ...header } = pageHeader ?? { title: last?.label ?? rootLabel };
  return <RouteHeaderPortalContext.Provider value={value}>
    {children}
    {enabled && target ? createPortal(<PageHeaderView
      {...header}
      className="ui-route-header"
      // The eyebrow is always the route's sidebar section, so every page reads the same way.
      eyebrow={defaultEyebrow}
      breadcrumbs={[{ label: rootLabel, onClick: onRootClick }, ...crumbs.slice(0, -1)]}
      title={crumbs.at(-1)?.label ?? title}
    />, target) : null}
  </RouteHeaderPortalContext.Provider>;
}

export function useRouteHeaderPortal() {
  return useContext(RouteHeaderPortalContext);
}
