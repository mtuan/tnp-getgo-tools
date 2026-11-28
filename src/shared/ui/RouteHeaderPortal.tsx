import { createContext, type ReactNode, useContext } from "react";

type RouteHeaderPortalValue = {
  enabled: boolean;
  target: HTMLElement | null;
  rootLabel: string;
  onRootClick: () => void;
};

const RouteHeaderPortalContext = createContext<RouteHeaderPortalValue>({
  enabled: false,
  target: null,
  rootLabel: "GetGo Tools",
  onRootClick: () => undefined,
});

export function RouteHeaderPortalProvider({ children, enabled, target, rootLabel = "GetGo Tools", onRootClick }: RouteHeaderPortalValue & { children: ReactNode }) {
  return <RouteHeaderPortalContext.Provider value={{ enabled, target, rootLabel, onRootClick }}>
    {children}
  </RouteHeaderPortalContext.Provider>;
}

export function useRouteHeaderPortal() {
  return useContext(RouteHeaderPortalContext);
}
