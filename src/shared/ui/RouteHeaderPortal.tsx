import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { BreadcrumbItem } from "./Breadcrumbs";

type RouteHeaderPortalValue = {
  enabled: boolean;
  target: HTMLElement | null;
  rootLabel: string;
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

export function RouteHeaderPortalProvider({ children, enabled, target, rootLabel = "GetGo Tools", onRootClick, ancestors }: Omit<RouteHeaderPortalValue, "registerHeader"> & { children: ReactNode }) {
  const [header, setHeader] = useState<ReactNode>(null);
  const registerHeader = useCallback((next: ReactNode) => setHeader(next), []);
  const value = useMemo(() => ({ enabled, target, rootLabel, onRootClick, ancestors, registerHeader }),
    [ancestors, enabled, onRootClick, registerHeader, rootLabel, target]);
  return <RouteHeaderPortalContext.Provider value={value}>
    {children}
    {enabled && target && header ? createPortal(header, target) : null}
  </RouteHeaderPortalContext.Provider>;
}

export function useRouteHeaderPortal() {
  return useContext(RouteHeaderPortalContext);
}
