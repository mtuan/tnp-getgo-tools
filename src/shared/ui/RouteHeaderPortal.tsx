import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { BreadcrumbItem } from "./Breadcrumbs";

type RouteHeaderPortalValue = {
  enabled: boolean;
  target: HTMLElement | null;
  rootLabel: string;
  /** First-line label of a route header whose page gives no eyebrow, so the header always reads as two lines. */
  defaultEyebrow?: string;
  onRootClick: () => void;
  ancestors?: BreadcrumbItem[];
  registerHeader(header: ReactNode): void;
};

const RouteHeaderPortalContext = createContext<RouteHeaderPortalValue>({
  enabled: false,
  target: null,
  rootLabel: "GetGo Tools",
  onRootClick: () => undefined,
  registerHeader: () => undefined,
});

export function RouteHeaderPortalProvider({ children, enabled, target, rootLabel = "GetGo Tools", defaultEyebrow, onRootClick, ancestors }: Omit<RouteHeaderPortalValue, "registerHeader"> & { children: ReactNode }) {
  const [header, setHeader] = useState<ReactNode>(null);
  const registerHeader = useCallback((next: ReactNode) => setHeader(next), []);
  const value = useMemo(() => ({ enabled, target, rootLabel, defaultEyebrow, onRootClick, ancestors, registerHeader }),
    [ancestors, defaultEyebrow, enabled, onRootClick, registerHeader, rootLabel, target]);
  return <RouteHeaderPortalContext.Provider value={value}>
    {children}
    {enabled && target && header ? createPortal(header, target) : null}
  </RouteHeaderPortalContext.Provider>;
}

export function useRouteHeaderPortal() {
  return useContext(RouteHeaderPortalContext);
}
