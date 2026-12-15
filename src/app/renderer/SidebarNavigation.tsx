import { useEffect, useState } from "react";
import { Apple, BriefcaseBusiness, ChevronDown, Code2, Flame, Gauge, FileText, Globe2, Library, LockKeyhole, Rocket, Settings, Smartphone, Wrench } from "lucide-react";
import type { AppSettings } from "../../shared/domain/models";
import en from "../../shared/localization/en.json";
import vi from "../../shared/localization/vi.json";
import { readPreference, writePreference } from "../../shared/ui/preferences";
import { otherToolsNavigation, primaryNavigation, settingsNavigation, type NavigableView, type View } from "./navigation";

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
  const [expandedV2Groups, setExpandedV2Groups] = useState(() => new Set(readPreference("v2-sidebar-groups", ["web", "topics", "firebase"])));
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
    const renderRouteItem = (item: { route: string; label: string; icon: typeof Gauge; exact?: boolean }, nested = false) => {
      const active = pathname === item.route || (!item.exact && pathname.startsWith(`${item.route}/`));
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
    const renderGroup = (id: "web" | "topics" | "firebase", label: string, Icon: typeof Globe2, routes: Array<{ route: string; label: string; icon: typeof Gauge }>) => {
      const open = expandedV2Groups.has(id);
      return <div className="sidebar-platform-group sidebar-expandable-group" key={id}>
        <button
          type="button"
          className="sidebar-submenu-trigger"
          aria-expanded={open && !collapsed}
          aria-controls={`sidebar-v2-${id}`}
          aria-label={label}
          title={collapsed ? label : undefined}
          onClick={() => {
            if (collapsed) onExpandSidebar();
            setExpandedV2Groups((current) => {
              const next = new Set(current);
              if (next.has(id) && !collapsed) next.delete(id); else next.add(id);
              writePreference("v2-sidebar-groups", [...next]);
              return next;
            });
          }}
        >
          <i><Icon size={18} strokeWidth={1.8} /></i>
          <span>{label}</span>
          {!collapsed && <ChevronDown className={`sidebar-submenu-chevron ${open ? "expanded" : ""}`} size={15} aria-hidden="true" />}
        </button>
        {open && !collapsed && <div id={`sidebar-v2-${id}`} className="sidebar-submenu-items">
          {routes.map((item) => renderRouteItem(item, true))}
        </div>}
      </div>;
    };
    return <nav className="sidebar-navigation" aria-label={v2Copy.navigation}>
      <div className="sidebar-navigation-group sidebar-navigation-group-0">
        {renderRouteItem({ route: "/v2", label: v2Copy.dashboard, icon: Gauge, exact: true })}
        {renderGroup("web", v2Copy.web, Globe2, [
          { route: "/v2/local", label: v2Copy.localWeb, icon: Code2 },
          { route: "/v2/web/deployment", label: v2Copy.deployment, icon: Rocket },
        ])}
        {renderRouteItem({ route: "/v2/ios", label: v2Copy.ios, icon: Apple })}
        {renderRouteItem({ route: "/v2/android", label: v2Copy.android, icon: Smartphone })}
        {renderGroup("topics", v2Copy.topics, Library, [
          { route: "/v2/topics/content", label: "V2", icon: Library },
          { route: "/v2/topics/content-v3", label: "V3", icon: Library },
          { route: "/v2/topics/source-pdfs", label: (locale === "vi" ? vi : en).sourcePdfs.navigation, icon: FileText },
          { route: "/v2/topics/source-sites", label: (locale === "vi" ? vi : en).sourceSites.navigation, icon: Globe2 },
          { route: "/v2/topics/access", label: v2Copy.manageTopicAccess, icon: LockKeyhole },
        ])}
        {renderGroup("firebase", v2Copy.firebase, Flame, [
          { route: "/v2/environments/development", label: v2Copy.development, icon: Flame },
          { route: "/v2/environments/production", label: v2Copy.production, icon: Flame },
        ])}
        {renderRouteItem({ route: "/v2/jobs", label: v2Copy.jobs, icon: BriefcaseBusiness })}
        {renderRouteItem({ route: "/v2/configs", label: v2Copy.configurations, icon: Settings })}
      </div>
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
