import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Apple, BriefcaseBusiness, ChevronDown, Flame, Gauge, Globe2, Library, Settings, Smartphone, Store, Trophy, Wrench } from "lucide-react";
import type { AppSettings } from "../../shared/domain/models";
import en from "../../shared/localization/en.json";
import vi from "../../shared/localization/vi.json";
import { otherToolsNavigation, primaryNavigation, settingsNavigation, type NavigableView, type View } from "./navigation";
import { environmentRoute, environments } from "../../shared/domain/environments";
import { marketRoot } from "../../features/market-preview/domain/market-routes";

const expandedKey = "getgo-tools:other-tools-expanded";
const isOtherTool = (view: View) => otherToolsNavigation.some((item) => item.id === view);

function readExpanded(view: View): boolean {
  if (isOtherTool(view)) return true;
  try { return localStorage.getItem(expandedKey) === "true"; }
  catch { return false; }
}

export function SidebarNavigation({ locale, view, collapsed, version = "v1", currentRoute = "", onExpandSidebar, onNavigate, onNavigateRoute }: {
  locale: AppSettings["locale"];
  view: View;
  collapsed: boolean;
  version?: "v1" | "v2";
  currentRoute?: string;
  onExpandSidebar(): void;
  onNavigate(view: NavigableView): void;
  onNavigateRoute?(route: string): void;
}) {
  const copy = locale === "vi" ? vi : en;
  const [expanded, setExpanded] = useState(() => readExpanded(view));
  const otherToolsLabel = locale === "vi" ? "Công cụ khác" : "Other Tools";
  const itemLabel = (item: (typeof primaryNavigation)[number]) => item.id === "topics"
    ? copy.contentV2.nav
    : item.id === "development"
      ? copy.deployment.targets.development
      : item.id === "deploy"
        ? copy.deployment.releaseManager.title
      : item.id === "payments"
        ? copy.payments.nav
    : item.id === "image-pdf"
      ? copy.imagePdf.nav
      : item.id === "screenshots"
        ? copy.screenshotManager.nav
        : item.id === "avatar-sets"
          ? locale === "vi" ? "Bộ ảnh đại diện" : "Avatar sets"
          : item.id === "access"
            ? copy.accessPolicy.tab
          : item.label;

  useEffect(() => {
    if (isOtherTool(view)) setExpanded(true);
  }, [view]);
  useEffect(() => {
    try { localStorage.setItem(expandedKey, String(expanded)); }
    catch { /* Storage can be unavailable in hardened renderer sessions. */ }
  }, [expanded]);

  const renderItem = (item: (typeof primaryNavigation)[number], nested = false) => {
    const Icon = item.icon;
    const label = itemLabel(item);
    return <button
      key={item.id}
      className={view === item.id ? "active" : ""}
      aria-current={view === item.id ? "page" : undefined}
      aria-label={label}
      title={collapsed && !nested ? label : undefined}
      onClick={() => onNavigate(item.id)}
    >
      <i><Icon size={nested ? 17 : 18} strokeWidth={1.8} /></i>
      <span>{label}</span>
    </button>;
  };

  if (version === "v2") {
    const v2Copy = copy.v2Dashboard;
    const pathname = (() => {
      try { return new URL(currentRoute, "app://getgo").pathname; }
      catch { return currentRoute.split("?")[0]; }
    })();
    const routeActive = (item: { route: string; exact?: boolean }) =>
      pathname === item.route || (!item.exact && pathname.startsWith(`${item.route}/`));
    const renderRouteItem = (item: { route: string; label: string; icon: typeof Gauge; exact?: boolean }, nested = false) => {
      const active = routeActive(item);
      const Icon = item.icon;
      return <button
        key={item.route}
        className={active ? "active" : ""}
        aria-current={active ? "page" : undefined}
        aria-label={item.label}
        title={collapsed && !nested ? item.label : undefined}
        onClick={() => onNavigateRoute?.(item.route)}
      >
        <i><Icon size={nested ? 17 : 18} strokeWidth={1.8} /></i>
        <span>{item.label}</span>
      </button>;
    };
    const sourceCopy = locale === "vi" ? vi : en;
    // Sections are titled with a small label instead of divider lines; the route breadcrumbs follow the same hierarchy.
    const renderSection = (id: string, label: string | null, children: ReactNode) => <div
      key={id}
      className={`sidebar-navigation-group sidebar-navigation-section sidebar-navigation-section-${id}`}
      role={label ? "group" : undefined}
      aria-label={label ?? undefined}
    >
      {label && !collapsed && <div className="sidebar-section-label" aria-hidden="true">{label}</div>}
      {children}
    </div>;
    return <nav className="sidebar-navigation" aria-label={v2Copy.navigation}>
      {renderSection("home", null, renderRouteItem({ route: "/v2", label: v2Copy.dashboard, icon: Gauge, exact: true }))}
      {/* Development: one page per platform, each laid out as local testing, then Dev, then Production. */}
      {renderSection("development", v2Copy.developmentSection, <>
        {renderRouteItem({ route: "/v2/web", label: v2Copy.web, icon: Globe2 })}
        {renderRouteItem({ route: "/v2/ios", label: v2Copy.ios, icon: Apple })}
        {renderRouteItem({ route: "/v2/android", label: v2Copy.android, icon: Smartphone })}
      </>)}
      {/* Content: V3 is the final quiz data. V2 topics, Source PDFs and Access keep their routes but are not listed. */}
      {renderSection("content", v2Copy.contentSection, <>
        {renderRouteItem({ route: "/v2/topics/content-v3", label: v2Copy.contentV3, icon: Library })}
        {renderRouteItem({ route: "/v2/topics/contests", label: v2Copy.contests, icon: Trophy })}
        {renderRouteItem({ route: marketRoot, label: copy.marketPreview.localTab, icon: Store })}
        {renderRouteItem({ route: "/v2/topics/source-sites", label: sourceCopy.sourceSites.navigation, icon: Globe2 })}
      </>)}
      {renderSection("firebase", v2Copy.firebase, <>
        {environments.map(({ target }) => <Fragment key={target}>{renderRouteItem({ route: environmentRoute(target), label: v2Copy[target], icon: Flame })}</Fragment>)}
      </>)}
      {renderSection("system", v2Copy.systemSection, <>
        {renderRouteItem({ route: "/v2/jobs", label: v2Copy.jobs, icon: BriefcaseBusiness })}
        {renderRouteItem({ route: "/v2/configs", label: v2Copy.configurations, icon: Settings })}
      </>)}
    </nav>;
  }

  return <nav className="sidebar-navigation" aria-label={locale === "vi" ? "Điều hướng chính" : "Main navigation"}>
    <div className="sidebar-navigation-group sidebar-navigation-group-0">
      {primaryNavigation.map((item) => renderItem(item))}
    </div>
    <div className="sidebar-navigation-group sidebar-navigation-group-1 sidebar-expandable-group">
      <button
        type="button"
        className={`sidebar-submenu-trigger ${!expanded && isOtherTool(view) ? "active" : ""}`.trim()}
        aria-expanded={expanded && !collapsed}
        aria-controls="sidebar-other-tools"
        aria-label={otherToolsLabel}
        title={collapsed ? otherToolsLabel : undefined}
        onClick={() => {
          if (collapsed) onExpandSidebar();
          setExpanded((value) => !value || collapsed);
        }}
      >
        <i><Wrench size={18} strokeWidth={1.8} /></i>
        <span>{otherToolsLabel}</span>
        {!collapsed && <ChevronDown className={`sidebar-submenu-chevron ${expanded ? "expanded" : ""}`} size={15} aria-hidden="true" />}
      </button>
      {expanded && !collapsed && <div id="sidebar-other-tools" className="sidebar-submenu-items">
        {otherToolsNavigation.map((item) => renderItem(item, true))}
      </div>}
    </div>
    <div className="sidebar-navigation-group sidebar-navigation-group-2">
      {settingsNavigation.map((item) => renderItem(item))}
    </div>
  </nav>;
}
