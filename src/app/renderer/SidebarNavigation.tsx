import { type ReactNode, useEffect, useState } from "react";
import { Apple, BriefcaseBusiness, Check, ChevronDown, Code2, Flame, Gauge, FileText, Globe2, Library, LockKeyhole, Rocket, Settings, Smartphone, Wrench } from "lucide-react";
import type { AppSettings } from "../../shared/domain/models";
import en from "../../shared/localization/en.json";
import vi from "../../shared/localization/vi.json";
import { ActionMenu } from "../../shared/ui/ActionMenu";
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
  const [expandedV2Groups, setExpandedV2Groups] = useState(() => new Set(readPreference("v2-sidebar-groups", ["web", "topics"])));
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
    const renderGroup = (id: "web" | "topics", label: string, Icon: typeof Globe2, routes: Array<{ route: string; label: string; icon: typeof Gauge }>) => {
      const open = expandedV2Groups.has(id);
      // The group is highlighted while one of its pages is open and its children are not visible.
      const childActive = routes.some(routeActive);
      if (collapsed) {
        // Collapsed: the group icon opens a flyout beside it (hover, click, Enter or Arrow keys) listing its pages.
        return <div className="sidebar-platform-group sidebar-expandable-group" key={id}>
          <ActionMenu
            label={label}
            placement="right"
            openOnHover
            menuClassName="sidebar-flyout-menu"
            items={[
              { id: `${id}-label`, type: "label", label },
              ...routes.map(item => ({
                id: item.route,
                label: item.label,
                icon: item.icon,
                trailingIcon: routeActive(item) ? Check : undefined,
                onSelect: () => onNavigateRoute?.(item.route),
              })),
            ]}
            renderTrigger={props => <button type="button" {...props} className={`sidebar-submenu-trigger ${childActive ? "active" : ""}`.trim()}>
              <i><Icon size={18} strokeWidth={1.8} /></i>
            </button>}
          />
        </div>;
      }
      return <div className="sidebar-platform-group sidebar-expandable-group" key={id}>
        <button
          type="button"
          className={`sidebar-submenu-trigger ${childActive && !open ? "active" : ""}`.trim()}
          aria-expanded={open}
          aria-controls={`sidebar-v2-${id}`}
          aria-label={label}
          onClick={() => {
            setExpandedV2Groups((current) => {
              const next = new Set(current);
              if (next.has(id)) next.delete(id); else next.add(id);
              writePreference("v2-sidebar-groups", [...next]);
              return next;
            });
          }}
        >
          <i><Icon size={18} strokeWidth={1.8} /></i>
          <span>{label}</span>
          <ChevronDown className={`sidebar-submenu-chevron ${open ? "expanded" : ""}`} size={15} aria-hidden="true" />
        </button>
        {open && <div id={`sidebar-v2-${id}`} className="sidebar-submenu-items">
          {routes.map((item) => renderRouteItem(item, true))}
        </div>}
      </div>;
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
      {renderSection("apps", v2Copy.appsSection, <>
        {renderGroup("web", v2Copy.web, Globe2, [
          { route: "/v2/local", label: v2Copy.localWeb, icon: Code2 },
          { route: "/v2/web/deployment", label: v2Copy.deployment, icon: Rocket },
        ])}
        {renderRouteItem({ route: "/v2/ios", label: v2Copy.ios, icon: Apple })}
        {renderRouteItem({ route: "/v2/android", label: v2Copy.android, icon: Smartphone })}
      </>)}
      {renderSection("content", v2Copy.contentSection, <>
        {renderGroup("topics", v2Copy.topics, Library, [
          { route: "/v2/topics/content", label: "V2", icon: Library },
          { route: "/v2/topics/content-v3", label: "V3", icon: Library },
        ])}
        {renderRouteItem({ route: "/v2/topics/source-pdfs", label: sourceCopy.sourcePdfs.navigation, icon: FileText })}
        {renderRouteItem({ route: "/v2/topics/source-sites", label: sourceCopy.sourceSites.navigation, icon: Globe2 })}
        {renderRouteItem({ route: "/v2/topics/access", label: v2Copy.manageTopicAccess, icon: LockKeyhole })}
      </>)}
      {renderSection("firebase", v2Copy.firebase, <>
        {renderRouteItem({ route: "/v2/environments/development", label: v2Copy.development, icon: Flame })}
        {renderRouteItem({ route: "/v2/environments/production", label: v2Copy.production, icon: Flame })}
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
