import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { BreadcrumbItem } from "./Breadcrumbs";
import { PageHeaderView, type PageHeaderProps } from "./PageHeaderView";

/**
 * The header a route shows in the shell's top bar. The shell always renders exactly one header here, built from
 * the route the moment navigation happens (`routeHeader`). Once the page mounts, its PageHeader hands over its
 * own title, crumbs and actions, and the same header shows those instead. Nothing is swapped or duplicated.
 */
export type RouteHeaderData = Omit<PageHeaderProps, "className"> & {
  /** The crumbs already hold the full trail (the route's own), so the ancestors are not added again. */
  fullTrail?: boolean;
};

type RouteHeaderPortalValue = {
  enabled: boolean;
  registerHeader(header: RouteHeaderData | null): void;
};

const RouteHeaderPortalContext = createContext<RouteHeaderPortalValue>({
  enabled: false,
  registerHeader: () => undefined,
});

export function RouteHeaderPortalProvider({ children, enabled, target, rootLabel = "GetGo Tools", defaultEyebrow, onRootClick, ancestors, routeHeader }: {
  children: ReactNode;
  enabled: boolean;
  target: HTMLElement | null;
  rootLabel?: string;
  /** First-line label of the route header: the route's sidebar section ("Application" on the dashboard). */
  defaultEyebrow?: string;
  onRootClick: () => void;
  ancestors?: BreadcrumbItem[];
  /** What the header shows from the route alone, before the page has handed over its own header. */
  routeHeader: RouteHeaderData;
}) {
  const [pageHeader, setPageHeader] = useState<RouteHeaderData | null>(null);
  const registerHeader = useCallback((next: RouteHeaderData | null) => setPageHeader(next), []);
  const value = useMemo(() => ({ enabled, registerHeader }), [enabled, registerHeader]);
  const { fullTrail, ...header } = pageHeader ?? routeHeader;
  const root = { label: rootLabel, onClick: onRootClick };
  return <RouteHeaderPortalContext.Provider value={value}>
    {children}
    {enabled && target ? createPortal(<PageHeaderView
      {...header}
      className="ui-route-header"
      // The eyebrow is always the route's sidebar section, so every page reads the same way.
      eyebrow={defaultEyebrow}
      breadcrumbs={[root, ...(fullTrail ? [] : ancestors ?? []), ...(header.breadcrumbs ?? [])]}
    />, target) : null}
  </RouteHeaderPortalContext.Provider>;
}

export function useRouteHeaderPortal() {
  return useContext(RouteHeaderPortalContext);
}
