import { PageErrorBoundary } from "../../shared/ui/PageErrorBoundary";
import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowLeft,
  Check,
  Copy,
  FolderOpen,
  LogIn,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
} from "lucide-react";
import type {
  AppSettings,
  SpeechLanguage,
  SpeechLanguageSettings,
  EnvironmentReadiness,
} from "../../shared/domain/models";
import { defaultSpeechSettings } from "../../features/speech/domain/speech-settings";
import { useAuth } from "../../features/authentication/components/AuthContext";
import { AccountMenu } from "../../features/authentication/components/AccountMenu";
import { GetGoIcon } from "../../shared/components/GetGoIcon";
import { StartupLoadingScreen } from "../../shared/components/StartupLoadingScreen";
import { PageTransition } from "../../shared/components/PageTransition";
import { Button } from "../../shared/ui/Button";
import { EmptyState } from "../../shared/ui/EmptyState";
import { FileQuestion, LayoutDashboard } from "lucide-react";
import { DialogFrame } from "../../shared/ui/DialogFrame";
import { PageLoading } from "../../shared/ui/PageLoading";
import { RouteHeaderPortalProvider } from "../../shared/ui/RouteHeaderPortal";
import { Select } from "../../shared/ui/Select";
import { deploymentTargetFromRoute, environmentOptions, versionCounterpartRoute, type NavigableView, type View } from "./navigation";
import { SidebarNavigation } from "./SidebarNavigation";
import { registerToastJobOpener, useToast } from "../../shared/ui/Toast";
import { StartupEnvironmentPage } from "../../features/settings/components/StartupEnvironmentPage";
import { useStartupEnvironment } from "../../features/settings/components/useStartupEnvironment";
import { SettingsPage } from "../../features/settings/components/SettingsPage";
import en from "../../shared/localization/en.json";
import vi from "../../shared/localization/vi.json";
import { JobsNotificationCenter } from "../../features/jobs/components/JobsNotificationCenter";
import { InterfaceScaleMenu } from "../../features/settings/components/InterfaceScaleMenu";
import { quizQuestionPageRoute } from "../../features/v2/domain/quiz-question-page-route";
import type { AiCliProviderPreference } from "../../shared/domain/ai-cli-provider";
import { marketRedirect, marketRoot } from "../../features/market-preview/domain/market-routes";
import { v2RouteTrail } from "../../shared/domain/v2-route-breadcrumbs";
import { isRouteRedirect } from "./route-history";
import { routeFromAddress } from "./route-address";
import { perfRouteLoad } from "../../shared/ui/perf-log";
import { environmentOfPath, isEnvironmentTarget } from "../../shared/domain/environments";

const rendererStartedAt = performance.now();
function parentRouteFor(route: string): string | null {
  const url = new URL(route, "app://getgo");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length <= 1) return null;
  const quizzes = parts.lastIndexOf("quizzes");
  if (quizzes >= 0 && parts.length >= quizzes + 2)
    return `/${parts.slice(0, quizzes).join("/")}`;
  return `/${parts.slice(0, -1).join("/")}`;
}

const rendererStartupLog = (
  stage: string,
  details: Record<string, unknown> = {},
) =>
  console.info(
    `[GetGo Tools][Renderer startup][+${Math.round(performance.now() - rendererStartedAt)}ms] ${stage}`,
    details,
  );

const SourcePdfsPage = lazy(() => import("../../features/source-pdf-sync/pages/SourcePdfsPage").then((module) => ({ default: module.SourcePdfsPage })));
const LocalMarketPage = lazy(() => import("../../features/market-preview/components/LocalMarketPage").then((module) => ({ default: module.LocalMarketPage })));
const ContestStructurePage = lazy(() => import("../../features/topics/pages/contest-structure/ContestStructurePage").then((module) => ({ default: module.ContestStructurePage })));
const SourceSitesPage = lazy(() => import("../../features/source-sites/pages/SourceSitesPage").then((module) => ({ default: module.SourceSitesPage })));
const JobsPage = lazy(() => import("../../features/jobs/pages/JobsPage").then((module) => ({ default: module.JobsPage })));
const JobDetailPage = lazy(() => import("../../features/jobs/pages/JobDetailPage").then((module) => ({ default: module.JobDetailPage })));
const QuestionFeedbackPage = lazy(() => import("../../features/feedback/pages/QuestionFeedbackPage").then((module) => ({ default: module.QuestionFeedbackPage })));
const DeploymentPage = lazy(() => import("../../features/deployment/pages/DeploymentPage").then((module) => ({ default: module.DeploymentPage })));
const DevelopmentDeploymentPage = lazy(() => import("../../features/deployment/pages/DeploymentPage").then((module) => ({ default: module.DevelopmentDeploymentPage })));
const ImagePdfPage = lazy(() =>
  import("../../features/image-pdf/pages/ImagePdfPage").then((module) => ({ default: module.ImagePdfPage })),
);
const AmcImportPage = lazy(() => import("../../features/amc-import/pages/AmcImportPage").then((module) => ({ default: module.AmcImportPage })));
const PaymentPackagesPage = lazy(() => import("../../features/payment-packages/pages/PaymentPackagesPage").then((module) => ({ default: module.PaymentPackagesPage })));
const AccessPolicyPage = lazy(() => import("../../features/access-policy/pages/AccessPolicyPage").then((module) => ({ default: module.AccessPolicyPage })));
const MembersPage = lazy(() => import("../../features/members/pages/MembersPage").then((module) => ({ default: module.MembersPage })));
const ContentSafetyPage = lazy(() => import("../../features/content-safety/pages/ContentSafetyPage").then((module) => ({ default: module.ContentSafetyPage })));
const AvatarSetsPage = lazy(() => import("../../features/avatar-sets/pages/AvatarSetsPage").then((module) => ({ default: module.AvatarSetsPage })));
const ScreenshotProjectsPage = lazy(() => import("../../features/screenshot-manager/pages/ScreenshotProjectsPage").then((module) => ({ default: module.ScreenshotProjectsPage })));
const DesignProjectsPage = lazy(() => import("../../features/design-projects/pages/DesignProjectsPage").then((module) => ({ default: module.DesignProjectsPage })));
const FilesystemLegacyManager = lazy(() =>
  import("../../features/topics/pages/FilesystemLegacyManager").then((module) => ({ default: module.FilesystemLegacyManager })),
);
const FilesystemContentV2Manager = lazy(() =>
  import("../../features/topics/pages/FilesystemContentV2Manager").then((module) => ({ default: module.FilesystemContentV2Manager })),
);
const V2DashboardPage = lazy(() => import("../../features/v2/pages/V2DashboardPage").then((module) => ({ default: module.V2DashboardPage })));
const V2WebDevelopmentPage = lazy(() => import("../../features/v2/pages/V2WebDevelopmentPage").then((module) => ({ default: module.V2WebDevelopmentPage })));
const V2ConfigurationsPage = lazy(() => import("../../features/v2/pages/V2ConfigurationsPage").then((module) => ({ default: module.V2ConfigurationsPage })));
const V2EnvironmentPage = lazy(() => import("../../features/v2/pages/V2EnvironmentPage").then((module) => ({ default: module.V2EnvironmentPage })));
const V2NativePage = lazy(() => import("../../features/v2/pages/V2NativePage").then((module) => ({ default: module.V2NativePage })));
const V2TopicsPage = lazy(() => import("../../features/v2/pages/V2TopicsPage").then((module) => ({ default: module.V2TopicsPage })));
const V2DynamicQuestionEditPage = lazy(() => import("../../features/v2/pages/V2DynamicQuestionEditPage").then((module) => ({ default: module.V2DynamicQuestionEditPage })));
const V2StaticQuestionEditPage = lazy(() => import("../../features/v2/pages/V2StaticQuestionEditPage").then((module) => ({ default: module.V2StaticQuestionEditPage })));

const lastRouteKey = "getgo-tools:last-route";
const sidebarCollapsedKey = "getgo-tools:sidebar-collapsed";
const readLastRoute = () => {
  try {
    const route = localStorage.getItem(lastRouteKey);
    return !route || route === "/dashboard" ? "/deploy" : route;
  } catch {
    return "/deploy";
  }
};
const readSidebarCollapsed = () => {
  try {
    return localStorage.getItem(sidebarCollapsedKey) === "true";
  } catch {
    return false;
  }
};
function viewFromRoute(route: string): View {
  let pathname: string;
  try {
    pathname = new URL(route, "app://getgo").pathname;
  } catch {
    pathname = route.split("?")[0];
  }
  if (pathname === "/v2" || pathname === "/v2/") return "v2";
  if (pathname === "/v2/web") return "v2-web";
  if (pathname === "/v2/configs") return "v2-configurations";
  if (pathname === "/v2/topics/source-pdfs" || pathname.startsWith("/v2/topics/source-pdfs/")) return "v2-source-pdfs";
  if (pathname === "/v2/topics/source-sites" || pathname.startsWith("/v2/topics/source-sites/")) return "v2-source-sites";
  if (pathname === "/v2/topics/contests" || pathname.startsWith("/v2/topics/contests/")) return "v2-contests";
  if (pathname === marketRoot || pathname.startsWith(`${marketRoot}/`)) return "v2-market";
  if (pathname === "/v2/topics" || pathname.startsWith("/v2/topics/")) return "v2-topics";
  if (environmentOfPath(pathname)) return "v2-environment";
  if (pathname === "/v2/ios") return "v2-ios";
  if (pathname === "/v2/android") return "v2-android";
  if (pathname.startsWith("/v2/")) pathname = pathname.slice(3);
  if (pathname === "/import/pdf") pathname = "/amc-import";
  if (pathname === "/import/images") pathname = "/image-pdf";
  if (pathname === "/deploy" || pathname.startsWith("/deploy/")) return "deploy";
  if (pathname === "/development") return "development";
  const staticView = [
    "feedbacks",
    "jobs",
    "amc-import",
    "image-pdf",
    "screenshots", "designs",
    "avatar-sets",
    "payments",
    "access",
    "members",
    "safe-words",
    "settings",
  ].find((value) => pathname === `/${value}` || (value === "jobs" && pathname.startsWith("/jobs/")) || (["screenshots", "designs"].includes(value) && pathname.startsWith(`/${value}/`)));
  if (staticView) return staticView as NavigableView;
  if (pathname === "/payment-packages") return "payments";
  if (pathname === "/feedback") return "feedbacks";
  const parts = pathname
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  if (parts[0] === "topics") {
    if (parts.length === 1) return "topics";
    if (parts.length === 2) return "topics";
    if (parts[2] !== "quizzes" || !parts[3]) return "not-found";
    if (parts.length === 4) return "topics";
    if (parts[4] !== "questions" || !parts[5] || parts.length !== 6)
      return "not-found";
    return "topics";
  }
  if (parts[0] !== "quizzes" || parts[1] !== "contests") return "not-found";
  if (parts.length === 2) return "quizzes";
  const contestId = parts[2];
  if (!contestId) return "not-found";
  if (parts.length === 3) return "quizzes";
  if (parts[3] !== "quizzes" || !parts[4]) return "not-found";
  if (parts.length === 5) return "quizzes";
  return parts.length === 7 && parts[5] === "questions" && Boolean(parts[6])
    ? "quizzes"
    : "not-found";
}
const legacyRouteFromV2 = (route: string) => route.startsWith("/v2/") ? route.slice(3) : route;
const jobIdFromRoute = (route: string): string | null => {
  try {
    const match = new URL(route, "app://getgo").pathname.match(/^\/(?:v2\/)?jobs\/([^/]+)\/?$/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};
const v2RouteFromLegacy = (route: string) => route.startsWith("/v2/") ? route : `/v2${route.startsWith("/") ? route : `/${route}`}`;
const legacyTopicsRouteFromV2 = (route: string) => route.replace(/^\/v2\/topics\/content(?:-v3)?(?=\/|\?|$)/, "/topics");
const v2TopicsRouteFromLegacy = (route: string) => route.replace(/^\/topics(?=\/|\?|$)/, "/v2/topics/content");
const normalizedRoute = (route: string) => {
  const value = route.trim();
  if (!value) return "/deploy";
  const normalized = value.startsWith("/") ? value : `/${value}`;
  try {
    const url = new URL(normalized, "app://getgo");
    // The Market preview link opens the last contest previewed.
    const market = marketRedirect(normalized);
    if (market) return market;
    if (url.pathname.startsWith(`${marketRoot}/`)) return normalized;
    // V3 is the final quiz data, so the Topics root opens it; V2 content stays reachable by its own route.
    if (url.pathname === "/v2/topics" || url.pathname === "/v2/topics/") return `/v2/topics/content-v3${url.search}`;
    if (url.pathname === "/v2/topics/source-pdfs" || url.pathname.startsWith("/v2/topics/source-pdfs/")
      || url.pathname === "/v2/topics/source-sites" || url.pathname.startsWith("/v2/topics/source-sites/")
      || url.pathname === "/v2/topics/contests" || url.pathname.startsWith("/v2/topics/contests/"))
      return normalized;
    if (url.pathname.startsWith("/v2/topics/") && !url.pathname.startsWith("/v2/topics/content") && !url.pathname.startsWith("/v2/topics/access"))
      return `/v2/topics/content${url.pathname.slice("/v2/topics".length)}${url.search}`;
    // Local Web and Web deployment were merged into one Web development page.
    if (url.pathname === "/v2/development" || url.pathname === "/v2/local" || url.pathname === "/v2/web/deployment") return `/v2/web${url.search}`;
    if (url.pathname === "/v2/configurations") return `/v2/configs${url.search}`;
    if (url.pathname === "/v2/deploy/staging" || url.pathname === "/v2/access") return `/v2/environments/development${url.search}`;
    if (url.pathname === "/v2/deploy/production") return `/v2/environments/production${url.search}`;
    // Per-question V3 pages are deprecated: a question opens on its quiz page.
    const quizQuestionPage = quizQuestionPageRoute(normalized);
    if (quizQuestionPage) return quizQuestionPage;
    const oldDynamicQuestion = /^(\/v2\/topics\/content\/[^/]+\/quizzes\/[^/]+)\/dynamic-questions\/([^/]+)\/edit\/?$/.exec(url.pathname);
    if (oldDynamicQuestion)
      return `${oldDynamicQuestion[1]}/${oldDynamicQuestion[2]}/dynamic${url.search}`;
    const oldStaticQuestion = /^(\/v2\/topics\/content\/[^/]+\/quizzes\/[^/]+)\/static-questions\/([^/]+)\/edit\/?$/.exec(url.pathname);
    if (oldStaticQuestion)
      return `${oldStaticQuestion[1]}/${oldStaticQuestion[2]}/static${url.search}`;
    const oldQuestionReview = /^(\/v2\/topics\/content\/[^/]+\/quizzes\/[^/]+)\/questions\/([^/]+)(?:\/review)?\/?$/.exec(url.pathname);
    if (oldQuestionReview)
      return `${oldQuestionReview[1]}/${oldQuestionReview[2]}${url.search}`;
    if (url.pathname.startsWith("/deploy/")) return "/deploy";
    if (url.pathname === "/payments" && url.searchParams.get("tab") === "access") return "/access";
  } catch { /* The route parser will handle malformed routes. */ }
  return normalized;
};
const isCanonicalV2QuestionDetailRedirect = (from: string, to: string) => {
  try {
    const fromPath = new URL(from, "app://getgo").pathname.replace(/\/$/, "");
    const toPath = new URL(to, "app://getgo").pathname.replace(/\/$/, "");
    return /^\/v2\/topics\/content\/[^/]+\/quizzes\/[^/]+\/questions\/[^/]+(?:\/review)?$/.test(fromPath)
      && /^\/v2\/topics\/content\/[^/]+\/quizzes\/[^/]+\/[^/]+$/.test(toPath);
  } catch {
    return false;
  }
};
export function App() {
  const toast = useToast();
  const auth = useAuth();
  const [initialRoute] = useState(() => normalizedRoute(readLastRoute()));
  const [view, setView] = useState<View>(() => viewFromRoute(initialRoute));
  const [settings, setSettings] = useState<AppSettings>({
    repositoryPath: null,
    environment: "development",
    localWebProtocol: "https",
    aiProfile: "thorough", aiCliProvider: "auto",
    locale: "en",
    appearance: "system",
    speech: structuredClone(defaultSpeechSettings),
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [choosingRepository, setChoosingRepository] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repositoryError, setRepositoryError] = useState<string | null>(null);
  const [currentRoute, setCurrentRoute] = useState(initialRoute);
  const [routeDraft, setRouteDraft] = useState(initialRoute);
  const [routeRequest, setRouteRequest] = useState({
    route: initialRoute,
    key: 0,
  });
  const [routeCopied, setRouteCopied] = useState(false);
  const [routeHeaderTarget, setRouteHeaderTarget] = useState<HTMLDivElement | null>(null);
  const [environmentReadiness, setEnvironmentReadiness] =
    useState<EnvironmentReadiness | null>(null);
  const [checkingEnvironment, setCheckingEnvironment] = useState(false);
  const startupEnvironment = useStartupEnvironment();
  const [savingAiProfile, setSavingAiProfile] = useState(false);
  const [restartingApp, setRestartingApp] = useState(false);
  const [appearance, setAppearance] = useState<{ source: "system" | "light" | "dark"; dark: boolean } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] =
    useState(readSidebarCollapsed);
  const [canNavigateBack, setCanNavigateBack] = useState(false);
  const jobDetailId = jobIdFromRoute(currentRoute);
  const environmentCheckId = useRef(0);
  const deploymentRouteSyncRef = useRef<string | null>(null);
  const localeChangeId = useRef(0);
  const quizBackAction = useRef<(() => void) | null>(null);
  const routeHistory = useRef<string[]>([]);
  const navigatingBack = useRef(false);
  /** Set by any click or key press; cleared when a route is applied. Tells user navigation from page redirects. */
  const userInputSinceRouteChange = useRef(true);
  useEffect(() => {
    const mark = () => { userInputSinceRouteChange.current = true; };
    window.addEventListener("pointerdown", mark, true);
    window.addEventListener("keydown", mark, true);
    return () => {
      window.removeEventListener("pointerdown", mark, true);
      window.removeEventListener("keydown", mark, true);
    };
  }, []);
  useEffect(() => window.getgo.onContentSafetyWarning((warning) => {
    const matches = warning.findings.slice(0, 4).map(item => `“${item.term}” at ${item.path}`).join("; ");
    toast.show({
      title: settings.locale === "vi" ? "Cảnh báo nội dung không phù hợp" : "Unsafe content warning",
      description: `${warning.label}: ${matches}${warning.findings.length > 4 ? `; +${warning.findings.length - 4}` : ""}`,
      variant: "error",
    });
  }), [settings.locale, toast]);

  async function choose() {
    setChoosingRepository(true);
    try {
      const result = await window.getgo.chooseRepository();
      if (result) {
        setSettings((s) => ({ ...s, repositoryPath: result }));
        setRepositoryError(null);
        toast.show({
          title: "Repository connected",
          description: result,
        });
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setRepositoryError(message);
    } finally {
      setChoosingRepository(false);
    }
  }
  async function changeEnvironment(environment: AppSettings["environment"]) {
    if (checkingEnvironment || environment === settings.environment) return;
    const previousSettings = settings;
    const checkId = ++environmentCheckId.current;
    setCheckingEnvironment(true);
    setEnvironmentReadiness(null);
    setSettings((current) => ({ ...current, environment }));
    let next: AppSettings;
    try {
      next = await window.getgo.setEnvironment(environment);
      if (checkId !== environmentCheckId.current) return;
      setSettings(next);
    } catch (cause) {
      if (checkId === environmentCheckId.current) {
        setSettings(previousSettings);
        setCheckingEnvironment(false);
      }
      toast.show({
        title: "Environment change failed",
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
      return;
    }
    const readinessCheck = window.getgo.checkEnvironmentReadiness;
    if (typeof readinessCheck !== "function") {
      await auth.refresh();
      if (checkId === environmentCheckId.current) setCheckingEnvironment(false);
      toast.show({
        title: "Restart required",
        description:
          "Restart GetGo Tools to load environment readiness checks.",
        variant: "info",
      });
      return;
    }
    let readiness: EnvironmentReadiness;
    try {
      [, readiness] = await Promise.all([auth.refresh(), readinessCheck()]);
    } finally {
      if (checkId === environmentCheckId.current) setCheckingEnvironment(false);
    }
    if (checkId !== environmentCheckId.current) return;
    setEnvironmentReadiness(readiness);
    if (readiness.ready) {
      toast.show({
        title: "Environment ready",
        description: `${next.environment} is connected to ${readiness.projectId}.`,
      });
      return;
    }
    const issues = readiness.checks
      .filter((check) => !check.ready)
      .map((check) => check.message);
    toast.show({
      title: `${next.environment} is not ready`,
      description: issues.join(" "),
      variant: "error",
    });
  }
  async function changeAiProfile(profile: AppSettings["aiProfile"]) {
    setSavingAiProfile(true);
    try {
      const next = await window.getgo.setAiProfile(profile);
      setSettings(next);
      toast.show({
        title: "AI profile updated",
        description:
          profile === "fast"
            ? "Fast uses a compact prompt and low reasoning."
            : "Thorough uses the full reference and medium reasoning.",
      });
    } catch (cause) {
      toast.show({
        title: "Could not update AI profile",
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
    } finally {
      setSavingAiProfile(false);
    }
  }
  async function changeLocale(locale: AppSettings["locale"]) {
    if (locale === settings.locale) return;
    const previousLocale = settings.locale;
    const requestId = ++localeChangeId.current;
    setSettings((current) => ({ ...current, locale }));
    document.documentElement.lang = locale;
    try {
      const next = await window.getgo.setLocale(locale);
      if (requestId !== localeChangeId.current) return;
      setSettings((current) => ({ ...current, locale: next.locale }));
      document.documentElement.lang = next.locale;
    } catch (cause) {
      if (requestId !== localeChangeId.current) return;
      setSettings((current) => ({ ...current, locale: previousLocale }));
      document.documentElement.lang = previousLocale;
      const copy = (locale === "vi" ? vi : en).v2Dashboard;
      toast.show({
        title: copy.localeChangeFailed,
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
    }
  }
  async function changeSpeechSettings(
    language: SpeechLanguage,
    value: SpeechLanguageSettings,
  ) {
    const next = await window.getgo.setSpeechSettings(language, value);
    setSettings(next);
  }
  async function restartApp() {
    setRestartingApp(true);
    try {
      await window.getgo.restartApp();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setRestartingApp(false);
      toast.show({
        title: "Could not restart GetGo Tools",
        description: message,
        variant: "error",
      });
    }
  }
  useEffect(() => {
    rendererStartupLog("App mounted");
    void window.getgo.getAppearance().then(setAppearance);
    // With Appearance set to Auto, keep the menu's state in step when the system switches light/dark.
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => void window.getgo.getAppearance().then(setAppearance);
    media.addEventListener("change", onSystemChange);
    return () => media.removeEventListener("change", onSystemChange);
  }, []);
  // The AI provider is one preference shared with Settings and the Jobs page picker; re-read it so the gear menu never shows a stale choice.
  const syncAiProviderFromSettings = () => {
    void window.getgo.getSettings().then(next => setSettings(current => ({ ...current, aiCliProvider: next.aiCliProvider }))).catch(() => undefined);
  };
  async function changeAiProvider(provider: AiCliProviderPreference) {
    if (provider === (settings.aiCliProvider ?? "auto")) return;
    try {
      const next = await window.getgo.setAiCliProvider(provider);
      setSettings(current => ({ ...current, aiCliProvider: next.aiCliProvider }));
    } catch (cause) {
      toast.show({ title: v2NavigationCopy.aiProviderChangeFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    }
  }
  useEffect(() => {
    window.getgo.getSettings()
      .then((value) => {
        rendererStartupLog("Settings received", {
          hasRepository: Boolean(value.repositoryPath),
        });
        setSettings(value);
        setSettingsLoaded(true);
        document.documentElement.lang = value.locale;
        if (typeof window.getgo.checkEnvironmentReadiness === "function") {
          const checkId = ++environmentCheckId.current;
          setCheckingEnvironment(true);
          void window.getgo
            .checkEnvironmentReadiness()
            .then((readiness) => {
              if (checkId === environmentCheckId.current)
                setEnvironmentReadiness(readiness);
            })
            .finally(() => {
              if (checkId === environmentCheckId.current)
                setCheckingEnvironment(false);
            });
        }
        setLoading(false);
      })
      .catch((cause) => {
        setSettingsLoaded(true);
        setError(String(cause));
        setLoading(false);
      });
  }, []);
  useEffect(() => {
    // Jobs started from this page remember it, so their job page can link back here.
    window.getgo.reportRoute?.(currentRoute);
    try {
      localStorage.setItem(lastRouteKey, currentRoute);
    } catch {
      /* Storage can be unavailable in hardened renderer sessions. */
    }
  }, [currentRoute]);
  useEffect(() => {
    setRouteDraft(currentRoute);
  }, [currentRoute]);
  useEffect(() => {
    try {
      localStorage.setItem(sidebarCollapsedKey, String(sidebarCollapsed));
    } catch {
      /* Storage can be unavailable in hardened renderer sessions. */
    }
  }, [sidebarCollapsed]);
  useEffect(() => {
    if (!routeCopied) return;
    const timeout = window.setTimeout(() => setRouteCopied(false), 1400);
    return () => window.clearTimeout(timeout);
  }, [routeCopied]);
  async function copyCurrentRoute() {
    try {
      await window.getgo.copyText(currentRoute);
      setRouteCopied(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  const updateQuizBackAction = useCallback((action: (() => void) | null) => {
    console.info("[GetGo Tools][Navigation] page back action", {
      route: currentRoute,
      available: Boolean(action),
      history: [...routeHistory.current],
    });
    quizBackAction.current = action;
    setCanNavigateBack(Boolean(action));
  }, [currentRoute]);
  const goToRoute = useCallback((route: string, options?: { reopen?: boolean }) => {
    const nextRoute = normalizedRoute(route);
    const canonicalRedirect = isCanonicalV2QuestionDetailRedirect(currentRoute, nextRoute)
      || isRouteRedirect(currentRoute, nextRoute, userInputSinceRouteChange.current);
    console.info("[GetGo Tools][Navigation] route request", {
      currentRoute,
      requestedRoute: route,
      nextRoute,
      reopen: Boolean(options?.reopen),
      navigatingBack: navigatingBack.current,
      canonicalRedirect,
      historyBefore: [...routeHistory.current],
    });
    if (nextRoute === currentRoute && !options?.reopen) {
      console.info("[GetGo Tools][Navigation] route unchanged", { currentRoute, nextRoute });
      // Pages report their unchanged route on every redraw, also while the user types in the address field:
      // the draft must stay as typed here.
      return;
    }
    if (
      nextRoute !== currentRoute
      && !navigatingBack.current
      && !canonicalRedirect
    ) routeHistory.current.push(currentRoute);
    navigatingBack.current = false;
    userInputSinceRouteChange.current = false;
    const nextView = viewFromRoute(nextRoute);
    if (nextView !== "quizzes") updateQuizBackAction(null);
    setView(nextView);
    setCurrentRoute(nextRoute);
    console.info("[GetGo Tools][Navigation] route applied", {
      previousRoute: currentRoute,
      nextRoute,
      historyAfter: [...routeHistory.current],
    });
    // Internal navigation updates the route without remounting the complete
    // page. The key is reserved for the explicit Refresh route action.
    setRouteRequest((request) => ({ route: nextRoute, key: request.key + (options?.reopen ? 1 : 0) }));
  }, [currentRoute, updateQuizBackAction]);
  const routeNavigation = useRef(goToRoute);
  useEffect(() => { routeNavigation.current = goToRoute; }, [goToRoute]);
  // Dev only: time every page load (tmp/ui-perf.log, `route-load`), and let scripts navigate for measurements.
  useEffect(() => { perfRouteLoad(currentRoute); }, [currentRoute, routeRequest.key]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __getgoNavigate?: (route: string) => void }).__getgoNavigate = route => routeNavigation.current(route);
  }, []);
  // Job-created toasts open their job: by id, or the newest job created around the time the toast appeared.
  useEffect(() => registerToastJobOpener(async (job, shownAt) => {
    if (typeof job === "string") return goToRoute(`/v2/jobs/${encodeURIComponent(job)}`);
    const jobs = await window.getgo.getBackgroundJobs().then(snapshot => snapshot.jobs, () => []);
    const newest = jobs
      .filter(item => Date.parse(item.createdAt) >= shownAt - 15_000)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    goToRoute(newest ? `/v2/jobs/${encodeURIComponent(newest.id)}` : "/v2/jobs");
  }, settings.locale === "vi" ? "Mở công việc" : "Open job"), [goToRoute, settings.locale]);
  const goBack = useCallback(() => {
    const previous = routeHistory.current.pop();
    console.info("[GetGo Tools][Navigation] history back", {
      currentRoute,
      previousRoute: previous ?? null,
      historyAfterPop: [...routeHistory.current],
    });
    if (!previous) return;
    navigatingBack.current = true;
    goToRoute(previous);
  }, [currentRoute, goToRoute]);
  const handleBack = useCallback(() => {
    const parentRoute = parentRouteFor(currentRoute);
    console.info("[GetGo Tools][Navigation] back clicked", {
      currentRoute,
      history: [...routeHistory.current],
      hasPageFallback: Boolean(quizBackAction.current),
      parentRoute,
      strategy: routeHistory.current.length > 0 ? "history" : quizBackAction.current ? "page-fallback" : parentRoute ? "parent" : "none",
    });
    if (routeHistory.current.length > 0) {
      goBack();
      return;
    }
    navigatingBack.current = true;
    if (quizBackAction.current) {
      quizBackAction.current();
      return;
    }
    if (parentRoute) goToRoute(parentRoute);
  }, [currentRoute, goBack, goToRoute]);
  useEffect(() => {
    const canonical = normalizedRoute(currentRoute);
    if (canonical !== currentRoute) goToRoute(canonical);
  }, [currentRoute, goToRoute]);
  // A route opened from outside the window (menu, notification) is the user's navigation, not a redirect.
  useEffect(() => window.getgo.onOpenRoute(route => {
    userInputSinceRouteChange.current = true;
    goToRoute(route);
  }), [goToRoute]);
  function refreshCurrentRoute() {
    routeHistory.current = [];
    navigatingBack.current = false;
    console.info("[GetGo Tools][Navigation] route refreshed", {
      currentRoute,
      historyCleared: true,
    });
    setRouteDraft(currentRoute);
    setRouteRequest((request) => ({
      route: currentRoute,
      key: request.key + 1,
    }));
  }
  function navigate(view: NavigableView) {
    if (view === "v2") {
      goToRoute("/v2");
      return;
    }
    if (view === "development") {
      goToRoute("/development");
      if (settings.environment !== "development") void changeEnvironment("development");
      return;
    }
    if (view === "deploy") {
      goToRoute("/deploy");
      return;
    }
    goToRoute(view === "quizzes" ? "/quizzes/contests" : `/${view}`);
  }

  const deploymentTarget = deploymentTargetFromRoute(currentRoute) ?? settings.environment;
  const isV2Route = currentRoute === "/v2" || currentRoute.startsWith("/v2/");
  const v2TopicsWorkspace = view === "v2-topics" && new URL(currentRoute, "app://getgo").pathname.startsWith("/v2/topics/content");
  const topicsDataset = /^\/v2\/topics\/content-v3(?:\/|\?|$)/.test(currentRoute) ? "v3" : "v2";
  const v2DynamicQuestionEdit = view === "v2-topics" && /^\/v2\/topics\/content(?:-v3)?\/.+\/quizzes\/[^/]+\/[^/]+\/dynamic\/?$/.test(
    new URL(currentRoute, "app://getgo").pathname,
  );
  const v2StaticQuestionEdit = view === "v2-topics" && /^\/v2\/topics\/content(?:-v3)?\/.+\/quizzes\/[^/]+\/[^/]+\/static\/?$/.test(
    new URL(currentRoute, "app://getgo").pathname,
  );
  const v2NavigationCopy = settings.locale === "vi" ? vi.v2Dashboard : en.v2Dashboard;
  const sourcePdfsCopy = settings.locale === "vi" ? vi.sourcePdfs : en.sourcePdfs;
  const sourceSitesCopy = settings.locale === "vi" ? vi.sourceSites : en.sourceSites;
  const v2RouteLabels = useMemo(() => ({
    development: v2NavigationCopy.developmentSection, content: v2NavigationCopy.contentSection, firebase: v2NavigationCopy.firebase, system: v2NavigationCopy.systemSection, topics: v2NavigationCopy.topics, quizzes: v2NavigationCopy.contentV3,
    sourcePdfs: sourcePdfsCopy.title, sourceSites: sourceSitesCopy.title, contests: v2NavigationCopy.contests, market: (settings.locale === "vi" ? vi : en).marketPreview.localTab, jobs: v2NavigationCopy.jobs, configurations: v2NavigationCopy.configurations,
    environments: { development: v2NavigationCopy.development, staging: v2NavigationCopy.staging, production: v2NavigationCopy.production },
  }), [sourcePdfsCopy.title, sourceSitesCopy.title, v2NavigationCopy, settings.locale]);
  const v2RouteTitle = view === "v2-web" ? v2NavigationCopy.web
      : view === "v2-ios" ? v2NavigationCopy.ios
        : view === "v2-android" ? v2NavigationCopy.android
          : view === "v2-environment" ? (isEnvironmentTarget(deploymentTarget) ? v2NavigationCopy[deploymentTarget] : v2NavigationCopy.development)
            : view === "v2-configurations" ? v2NavigationCopy.configurations
              : view === "v2-topics" ? v2NavigationCopy.topics
              : view === "v2-source-pdfs" ? sourcePdfsCopy.title
              : view === "v2-source-sites" ? sourceSitesCopy.title
              : view === "v2-contests" ? v2NavigationCopy.contests
              : view === "v2-market" ? v2RouteLabels.market
            : view === "jobs" ? v2NavigationCopy.jobs
              : v2NavigationCopy.dashboard;
  const v2Trail = useMemo(() => v2RouteTrail(currentRoute, v2RouteTitle, v2RouteLabels), [currentRoute, v2RouteTitle, v2RouteLabels]);

  useEffect(() => {
    const target = deploymentTargetFromRoute(currentRoute);
    if (!target) {
      deploymentRouteSyncRef.current = null;
      return;
    }
    if (target === settings.environment || checkingEnvironment || deploymentRouteSyncRef.current === currentRoute) return;
    deploymentRouteSyncRef.current = currentRoute;
    void changeEnvironment(target);
  }, [checkingEnvironment, currentRoute, settings.environment]);

  function environmentSwitcher(className?: string) {
    if (!settingsLoaded)
      return (
        <div
          className={["environment-switcher", className]
            .filter(Boolean)
            .join(" ")}
        >
          <span className="environment-loading" role="status">
            Loading target…
          </span>
        </div>
      );
    const failedChecks = environmentReadiness?.checks
      .filter((check) => !check.ready)
      .map((check) => check.message)
      .join(" ");
    const statusLabel = checkingEnvironment
      ? `Checking ${settings.environment}`
      : environmentReadiness?.ready
        ? `${settings.environment} is ready`
        : environmentReadiness
          ? `${settings.environment} is not ready. ${failedChecks}`
          : `${settings.environment} status is unknown`;
    const readinessClass = checkingEnvironment
      ? "environment-checking"
      : environmentReadiness?.ready
        ? "environment-ready"
        : environmentReadiness
          ? "environment-not-ready"
          : "environment-unknown";
    const selectColor = environmentReadiness?.ready
      ? "success"
      : environmentReadiness
        ? "danger"
        : "normal";
    return (
      <div
        className={["environment-switcher", className]
          .filter(Boolean)
          .join(" ")}
      >
        <Select
          title={statusLabel}
          color={selectColor}
          className={readinessClass}
          value={settings.environment}
          options={environmentOptions}
          disabled={checkingEnvironment}
          onValueChange={(value) =>
            void changeEnvironment(value as AppSettings["environment"])
          }
        />
      </div>
    );
  }

  if (loading || !startupEnvironment.readiness)
    return <StartupLoadingScreen settingsLoaded={settingsLoaded} />;

  if (!startupEnvironment.readiness.ready)
    return <StartupEnvironmentPage
      locale={settings.locale}
      readiness={startupEnvironment.readiness}
      checking={startupEnvironment.checking}
      restarting={restartingApp}
      onRecheck={startupEnvironment.check}
      onOpenConfiguration={() => void window.getgo.openEnvironmentConfiguration()}
      onRestart={() => void restartApp()}
    />;
  return (
    <RouteHeaderPortalProvider
      enabled={isV2Route}
      target={routeHeaderTarget}
      rootLabel="GetGo Tools"
      defaultEyebrow={v2Trail[0]?.key.startsWith("section:") ? v2Trail[0].label : (settings.locale === "vi" ? "Ứng dụng" : "Application")}
      onRootClick={() => goToRoute("/v2")}
      trail={v2Trail}
      onNavigate={goToRoute}
      loadingLabel={settings.locale === "vi" ? "Đang tải" : "Loading"}
    >
    <div
      className={`app-shell ${isV2Route ? "v2-app-shell" : ""} ${sidebarCollapsed ? "sidebar-collapsed" : ""}`.trim()}
    >
      <div className="routebar">
        {isV2Route && <Button
          className="route-common-action"
          variant="icon"
          icon={<ArrowLeft size={17} />}
          disabled={routeHistory.current.length === 0 && !canNavigateBack && !parentRouteFor(currentRoute)}
          aria-label={settings.locale === "vi" ? "Quay lại" : "Go back"}
          title={settings.locale === "vi" ? "Quay lại" : "Go back"}
          onClick={handleBack}
        />}
        {!isV2Route && <Button
          className="route-version-switch"
          variant="outline"
          icon={<ArrowLeftRight size={15} />}
          onClick={() => goToRoute(versionCounterpartRoute(currentRoute))}
        >
          {isV2Route
            ? (settings.locale === "vi" ? vi.v2Dashboard.switchToV1 : en.v2Dashboard.switchToV1)
            : (settings.locale === "vi" ? vi.v2Dashboard.switchToV2 : en.v2Dashboard.switchToV2)}
        </Button>}
        <form className="route-address" onSubmit={(event) => {
          event.preventDefault();
          const address = routeFromAddress(routeDraft);
          if (!address) {
            setRouteDraft(currentRoute);
            return;
          }
          // Open a typed route from its URL, including query-only changes to
          // pages that keep their own tab and question selection.
          goToRoute(address, { reopen: normalizedRoute(address) !== currentRoute });
          setRouteDraft(normalizedRoute(address));
          const active = document.activeElement;
          if (active instanceof HTMLInputElement && event.currentTarget.contains(active)) active.blur();
        }}>
          <input
            className="route-value"
            value={routeDraft}
            aria-label={settings.locale === "vi" ? "Đường dẫn ứng dụng" : "Application route"}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            onMouseDown={(event) => {
              // The first click selects the whole route, so a paste replaces it. The browser's own click would
              // clear that selection and put the caret inside the old route.
              if (event.button !== 0 || document.activeElement === event.currentTarget) return;
              event.preventDefault();
              event.currentTarget.focus();
            }}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setRouteDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                if (event.key === "Enter") event.preventDefault();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setRouteDraft(currentRoute);
                event.currentTarget.blur();
              }
            }}
          />
          {!isV2Route && <div className="route-actions">
            <button
              type="button"
              onClick={refreshCurrentRoute}
              aria-label="Refresh route"
              title="Refresh route"
            >
              <RefreshCw size={16} />
            </button>
            <button
              type="button"
              onClick={() => void copyCurrentRoute()}
              aria-label={routeCopied ? "Route copied" : "Copy route"}
              title={routeCopied ? "Copied" : "Copy route"}
            >
              {routeCopied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          </div>}
        </form>
        {isV2Route && <>
          <Button className="route-common-action" variant="icon" icon={routeCopied ? <Check size={17} /> : <Copy size={17} />} aria-label={routeCopied ? "Route copied" : "Copy route"} title={routeCopied ? "Copied" : "Copy route"} onClick={() => void copyCurrentRoute()} />
          <Button className="route-common-action" variant="icon" icon={<RefreshCw size={17} />} aria-label="Refresh route" title="Refresh route" onClick={refreshCurrentRoute} />
          <JobsNotificationCenter locale={settings.locale} onNavigate={goToRoute} />
          <InterfaceScaleMenu
            copy={v2NavigationCopy}
            locale={settings.locale}
            appearance={appearance?.source}
            aiProvider={settings.aiCliProvider ?? "auto"}
            onOpen={syncAiProviderFromSettings}
            onLocaleChange={locale => void changeLocale(locale)}
            onAppearanceChange={source => void window.getgo.setAppearance(source).then(setAppearance)}
            onAiProviderChange={provider => void changeAiProvider(provider)}
            onVersionChange={() => goToRoute(versionCounterpartRoute(currentRoute))}
          />
        </>}
      </div>
      <aside className={`sidebar ${isV2Route ? "v2-sidebar" : ""}`.trim()}>
        {!isV2Route && <div className="brand">
          <div className="brand-mark">
            <GetGoIcon size={38} />
          </div>
          <div className="brand-copy">
            <strong>GetGo</strong>
            <span>TOOLS</span>
          </div>
        </div>}
        <SidebarNavigation
          locale={settings.locale}
          view={view}
          collapsed={sidebarCollapsed}
          version={isV2Route ? "v2" : "v1"}
          currentRoute={currentRoute}
          onExpandSidebar={() => setSidebarCollapsed(false)}
          onNavigate={navigate}
          onNavigateRoute={goToRoute}
        />
        <div className="sidebar-footer">
          {!isV2Route && <div className="sidebar-footer-info">
            <span className="sidebar-workspace">
              <span className="status-dot" />
              Local workspace
            </span>
            <strong>v0.1.0</strong>
          </div>}
          <Button
            className="ui-page-header-folder sidebar-toggle"
            icon={sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            variant="icon"
            aria-label={sidebarCollapsed ? (settings.locale === "vi" ? "Mở rộng thanh bên" : "Expand sidebar") : (settings.locale === "vi" ? "Thu gọn thanh bên" : "Collapse sidebar")}
            title={sidebarCollapsed ? (settings.locale === "vi" ? "Mở rộng thanh bên" : "Expand sidebar") : (settings.locale === "vi" ? "Thu gọn thanh bên" : "Collapse sidebar")}
            onClick={() => setSidebarCollapsed((value) => !value)}
          />
        </div>
      </aside>
      <main>
        <header
          className={`topbar ${isV2Route ? "v2-app-header" : settings.environment === "production" ? "production-header" : ""}`}
        >
          {isV2Route ? <>
            <div className="v2-route-header-slot" ref={setRouteHeaderTarget} />
          </> : <div className="topbar-leading">
              {canNavigateBack && (
                <Button
                  className="ui-page-header-folder topbar-back"
                  icon={<ArrowLeft />}
                  variant="icon"
                  aria-label="Go back"
                  title="Go back"
                  onClick={() => quizBackAction.current?.()}
                />
              )}
              <button className="repository" onClick={choose}>
                <span>Repository</span>
                <strong>
                  {settings.repositoryPath?.split(/[\\/]/).pop() ??
                    "Choose folder"}
                </strong>
              </button>
            </div>}
          {!isV2Route && <div className="top-actions">
            {environmentSwitcher("compact")}
            {auth.state.user ? (
              <AccountMenu user={auth.state.user} onSignOut={auth.signOut} />
            ) : (
              <Button disabled={auth.loading} onClick={auth.requestLogin}>
                <LogIn size={15} />
                Sign in
              </Button>
            )}
          </div>}
        </header>
        <div className="content">
          <PageTransition
            key={routeRequest.key}
            trigger={[view, settings.repositoryPath]}
          >
            <PageErrorBoundary resetKey={currentRoute} title={settings.locale === "vi" ? "Trang này gặp lỗi và không hiển thị được." : undefined}>
            {error && (
              <div className="error-banner" role="alert">
                <strong>Application error</strong>
                <span>{error}</span>
                <button
                  className="error-banner-close"
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setError(null)}
                >
                  ×
                </button>
              </div>
            )}
            {view === "not-found" && (
              <section className="not-found-page">
                <EmptyState icon={<FileQuestion />} title={settings.locale === "vi" ? "Không tìm thấy trang" : "Page not found"}
                  description={<>{settings.locale === "vi" ? "Không có trang nào của GetGo Tools ở " : "No GetGo Tools page matches "}<code>{currentRoute}</code>.</>}
                  action={<Button variant="solid" color="primary" icon={<LayoutDashboard />} onClick={() => goToRoute("/v2")}>{settings.locale === "vi" ? "Về trang chính" : "Go to dashboard"}</Button>} />
              </section>
            )}
            {view === "v2" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2DashboardPage locale={settings.locale} onNavigate={goToRoute} />
              </Suspense>
            )}
            {view === "v2-web" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2WebDevelopmentPage locale={settings.locale} />
              </Suspense>
            )}
            {view === "v2-configurations" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2ConfigurationsPage locale={settings.locale} settings={settings} readiness={environmentReadiness} user={auth.state.user} checkingEnvironment={checkingEnvironment} choosingRepository={choosingRepository} authLoading={auth.loading} onChooseRepository={() => void choose()} onSignIn={auth.requestLogin} onSignOut={auth.signOut} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "v2-source-pdfs" && (
              <Suspense fallback={<PageLoading label={sourcePdfsCopy.loading} />}>
                <SourcePdfsPage locale={settings.locale} route={currentRoute} onNavigate={goToRoute} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "v2-contests" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <ContestStructurePage locale={settings.locale} route={currentRoute} onNavigate={goToRoute} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "v2-market" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <LocalMarketPage locale={settings.locale} route={currentRoute} onNavigate={goToRoute} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "v2-source-sites" && (
              <Suspense fallback={<PageLoading label={sourceSitesCopy.loading} />}>
                <SourceSitesPage locale={settings.locale} route={currentRoute} onNavigate={goToRoute} />
              </Suspense>
            )}
            {view === "v2-topics" && !v2TopicsWorkspace && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2TopicsPage locale={settings.locale} environment={settings.environment} onNavigate={goToRoute} />
              </Suspense>
            )}
            {settings.repositoryPath && v2DynamicQuestionEdit && (
              checkingEnvironment
                ? <PageLoading label={settings.locale === "vi" ? "Đang tải câu hỏi động" : "Loading dynamic question"} />
                : <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                  <V2DynamicQuestionEditPage
                    locale={settings.locale}
                    route={routeRequest.route}
                    onNavigate={goToRoute}
                    onBackActionChange={updateQuizBackAction}
                  />
                </Suspense>
            )}
            {settings.repositoryPath && v2StaticQuestionEdit && (
              checkingEnvironment
                ? <PageLoading label={settings.locale === "vi" ? "Đang tải câu hỏi tĩnh" : "Loading static question"} />
                : <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                  <V2StaticQuestionEditPage
                    locale={settings.locale}
                    route={routeRequest.route}
                    onNavigate={goToRoute}
                    onBackActionChange={updateQuizBackAction}
                  />
                </Suspense>
            )}
            {settings.repositoryPath && view === "v2-topics" && v2TopicsWorkspace && !v2DynamicQuestionEdit && !v2StaticQuestionEdit && (
              checkingEnvironment
                ? <PageLoading label={settings.locale === "vi" ? "Đang tải chủ đề" : "Loading topics"} />
                : <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                  <FilesystemContentV2Manager
                    key={`${settings.environment}:${topicsDataset}`}
                    locale={settings.locale}
                    environment={settings.environment}
                    speechSettings={settings.speech}
                    initialRoute={legacyTopicsRouteFromV2(routeRequest.route)}
                    onRouteChange={(route, options) => (options?.reopen ? routeNavigation.current : goToRoute)(topicsDataset === "v3"
                      ? route.replace(/^\/topics(?=\/|\?|$)/, "/v2/topics/content-v3")
                      : v2TopicsRouteFromLegacy(route), options)}
                    onOpenJobs={() => goToRoute("/v2/jobs")}
                    onBackActionChange={updateQuizBackAction}
                    onSpeechSettingsChange={changeSpeechSettings}
                    version="v2"
                    dataset={topicsDataset}
                  />
                </Suspense>
            )}
            {settings.repositoryPath && view === "v2-environment" && (checkingEnvironment || settings.environment !== deploymentTarget) && (
              <PageLoading label={(settings.locale === "vi" ? vi : en).v2Workflow.switchingEnvironment} />
            )}
            {settings.repositoryPath && view === "v2-environment" && !checkingEnvironment && settings.environment === deploymentTarget && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2EnvironmentPage locale={settings.locale} target={isEnvironmentTarget(deploymentTarget) ? deploymentTarget : "development"} route={currentRoute} onNavigate={goToRoute} />
              </Suspense>
            )}
            {view === "v2-ios" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2NativePage locale={settings.locale} platform="ios" onNavigate={goToRoute} />
              </Suspense>
            )}
            {view === "v2-android" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <V2NativePage locale={settings.locale} platform="android" onNavigate={goToRoute} />
              </Suspense>
            )}
            {isV2Route && view === "jobs" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                {jobDetailId
                  ? <JobDetailPage id={jobDetailId} locale={settings.locale} onNavigate={goToRoute} routeBase="/v2/jobs" />
                  : <JobsPage locale={settings.locale} onNavigate={goToRoute} routeBase="/v2/jobs" />}
              </Suspense>
            )}
            {!settings.repositoryPath &&
            !loading &&
            view !== "not-found" &&
            view !== "image-pdf" &&
            view !== "amc-import" &&
            view !== "screenshots" && view !== "designs" &&
            view !== "avatar-sets" && view !== "access" && view !== "v2" &&
            (!isV2Route || view === "v2-environment") ? (
              <section className="welcome">
                <div className="welcome-mark">
                  <GetGoIcon size={56} />
                </div>
                <h1>Connect your quiz repository</h1>
                <p>
                  Select the local <code>tnp-getgo-quizzes</code> folder to
                  inspect quiz lifecycle and build status.
                </p>
                <Button
                  loading={choosingRepository}
                  variant="primary"
                  onClick={() => void choose()}
                >
                  Choose repository
                </Button>
              </section>
            ) : null}
            {settings.repositoryPath && view === "quizzes" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <FilesystemLegacyManager
                  locale={settings.locale}
                  speechSettings={settings.speech}
                  initialRoute={routeRequest.route}
                  onRouteChange={setCurrentRoute}
                  onOpenJobs={() => goToRoute(isV2Route ? "/v2/jobs" : "/jobs")}
                  onBackActionChange={updateQuizBackAction}
                  onSpeechSettingsChange={changeSpeechSettings}
                />
              </Suspense>
            )}
            {settings.repositoryPath && view === "topics" && (
              checkingEnvironment
                ? <PageLoading label={settings.locale === "vi" ? "Đang tải chủ đề" : "Loading topics"} />
                : <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <FilesystemContentV2Manager
                  key={settings.environment}
                  locale={settings.locale}
                  environment={settings.environment}
                  speechSettings={settings.speech}
                  initialRoute={legacyRouteFromV2(routeRequest.route)}
                  onRouteChange={(route) => isV2Route ? goToRoute(v2RouteFromLegacy(route)) : setCurrentRoute(route)}
                  onOpenJobs={() => goToRoute(isV2Route ? "/v2/jobs" : "/jobs")}
                  onBackActionChange={updateQuizBackAction}
                  onSpeechSettingsChange={changeSpeechSettings}
                />
              </Suspense>
            )}
            {settings.repositoryPath && view === "feedbacks" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <QuestionFeedbackPage
                  onOpenQuestion={(topicId, quizId, questionId) => {
                    const questionNo = questionId.replace(/^q/i, "");
                    goToRoute(`/topics/${encodeURIComponent(topicId)}/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(questionNo)}?tab=static`);
                  }}
                />
              </Suspense>
            )}
            {settings.repositoryPath && view === "jobs" && !isV2Route && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                {jobDetailId
                  ? <JobDetailPage id={jobDetailId} locale={settings.locale} onNavigate={goToRoute} />
                  : <JobsPage locale={settings.locale} onNavigate={goToRoute} />}
              </Suspense>
            )}
            {settings.repositoryPath && view === "deploy" && !isV2Route && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                {!isV2Route ? <DeploymentPage
                  locale={settings.locale}
                  environment={deploymentTarget}
                  onOpenJobs={() => goToRoute(isV2Route ? "/v2/jobs" : "/jobs")}
                  route={currentRoute}
                  onNavigate={setCurrentRoute}
                /> : <DeploymentPage
                  locale={settings.locale}
                  environment={deploymentTarget}
                  onOpenJobs={() => goToRoute(isV2Route ? "/v2/jobs" : "/jobs")}
                  route={legacyRouteFromV2(currentRoute)}
                  onNavigate={(route) => setCurrentRoute(v2RouteFromLegacy(route))}
                />}
              </Suspense>
            )}
            {settings.repositoryPath && view === "development" && !isV2Route && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <DevelopmentDeploymentPage locale={settings.locale} environment="development" onOpenJobs={() => goToRoute(isV2Route ? "/v2/jobs" : "/jobs")} />
              </Suspense>
            )}
            {view === "image-pdf" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <ImagePdfPage locale={settings.locale} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "amc-import" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <AmcImportPage locale={settings.locale} onOpenQuiz={(route) => goToRoute(isV2Route ? v2RouteFromLegacy(route) : route)} />
              </Suspense>
            )}
            {view === "screenshots" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <ScreenshotProjectsPage locale={settings.locale} initialRoute={currentRoute} onRouteChange={setCurrentRoute} />
              </Suspense>
            )}
            {view === "designs" && <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}><DesignProjectsPage locale={settings.locale} initialRoute={currentRoute} onRouteChange={setCurrentRoute} /></Suspense>}
            {view === "avatar-sets" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <AvatarSetsPage locale={settings.locale} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "payments" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}><PaymentPackagesPage locale={settings.locale} environment={settings.environment} initialRoute={routeRequest.route} onRouteChange={setCurrentRoute} /></Suspense>
            )}
            {view === "access" && !isV2Route && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <AccessPolicyPage locale={settings.locale} />
              </Suspense>
            )}
            {view === "members" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}>
                <MembersPage locale={settings.locale} environment={settings.environment} />
              </Suspense>
            )}
            {settings.repositoryPath && view === "safe-words" && (
              <Suspense fallback={<PageLoading label={settings.locale === "vi" ? "Đang tải trang" : "Loading page"} />}><ContentSafetyPage locale={settings.locale} /></Suspense>
            )}
            {settings.repositoryPath && view === "settings" && (
              <SettingsPage settings={settings} initialRoute={routeRequest.route} loading={loading} choosingRepository={choosingRepository} checkingEnvironment={checkingEnvironment} savingAiProfile={savingAiProfile} restartingApp={restartingApp} onRouteChange={setCurrentRoute} onChooseRepository={() => void choose()} onChangeEnvironment={value => void changeEnvironment(value)} onChangeLocale={value => void changeLocale(value)} onChangeAiProfile={value => void changeAiProfile(value)} onSettingsChange={setSettings} onRestart={() => void restartApp()} />
            )}
            </PageErrorBoundary>
          </PageTransition>
        </div>
      </main>
      {routeCopied && (
        <div className="copy-toast" role="status" aria-live="polite">
          <Check size={16} />
          Route copied
        </div>
      )}
      {repositoryError && (
        <DialogFrame
          presentation="modal"
          className="repository-error-dialog"
          hideFooter
          title="Could not open repository"
          busy={choosingRepository}
          error={null}
          onClose={() => setRepositoryError(null)}
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="repository-error-content">
            <i>
              <AlertTriangle />
            </i>
            <div>
              <strong>
                The selected folder is not a valid quiz repository.
              </strong>
              <span>{repositoryError}</span>
            </div>
          </div>
          <div className="repository-error-actions">
            <Button
              disabled={choosingRepository}
              onClick={() => setRepositoryError(null)}
            >
              Close
            </Button>
            <Button
              icon={<FolderOpen size={15} />}
              loading={choosingRepository}
              variant="solid"
              onClick={() => void choose()}
            >
              Choose another folder
            </Button>
          </div>
        </DialogFrame>
      )}
      {loading && (
        <div className="loading">
          <span />
          Loading files…
        </div>
      )}
    </div>
    </RouteHeaderPortalProvider>
  );
}
