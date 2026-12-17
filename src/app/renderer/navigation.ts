import { BriefcaseBusiness, Camera, Code2, CreditCard, FileDown, Images, KeyRound, Library, MessageSquareWarning, Rocket, Settings, ShieldCheck, UserRoundCog, UsersRound, type LucideIcon } from "lucide-react";
import type { AppSettings } from "../../shared/domain/models";
import type { SelectOption } from "../../shared/ui/Select";

export type View = "v2" | "v2-web" | "v2-environment" | "v2-ios" | "v2-android" | "v2-configurations" | "v2-topics" | "v2-source-pdfs" | "v2-source-sites" | "topics" | "quizzes" | "feedbacks" | "jobs" | "development" | "deploy"
  | "amc-import" | "image-pdf" | "screenshots" | "designs" | "avatar-sets" | "payments" | "access" | "members" | "safe-words" | "settings" | "not-found";
export type NavigableView = Exclude<View, "not-found">;
type NavigationItem = { id: NavigableView; label: string; icon: LucideIcon };

export const primaryNavigation: NavigationItem[] = [
  { id: "development", label: "Development", icon: Code2 },
  { id: "deploy", label: "Deploy", icon: Rocket },
  { id: "jobs", label: "Jobs", icon: BriefcaseBusiness },
  { id: "topics", label: "Topics", icon: Library },
  { id: "feedbacks", label: "Feedbacks", icon: MessageSquareWarning },
  { id: "payments", label: "Payments", icon: CreditCard },
];
export const otherToolsNavigation: NavigationItem[] = [
  { id: "amc-import", label: "AMC importer", icon: FileDown },
  { id: "image-pdf", label: "Image to PDF", icon: Images },
  { id: "screenshots", label: "Screenshots", icon: Camera },
  { id: "avatar-sets", label: "Avatar sets", icon: UserRoundCog },
  { id: "access", label: "Access", icon: KeyRound },
  { id: "members", label: "Members", icon: UsersRound },
  { id: "safe-words", label: "Safe words", icon: ShieldCheck },
];
export const settingsNavigation: NavigationItem[] = [{ id: "settings", label: "Settings", icon: Settings }];
export const environmentOptions: SelectOption[] = [
  { value: "development", label: "Development" },
  { value: "staging", label: "Staging" },
  { value: "production", label: "Production" },
];

export const deploymentTargets = ["staging", "production"] as const satisfies readonly AppSettings["environment"][];

export function deploymentTargetFromRoute(route: string): AppSettings["environment"] | null {
  let pathname: string;
  try { pathname = new URL(route, "app://getgo").pathname; }
  catch { pathname = route.split("?")[0]; }
  const environmentTarget = pathname.match(/^\/v2\/environments\/(development|staging|production)(?:\/|$)/)?.[1];
  if (environmentTarget === "development" || environmentTarget === "staging" || environmentTarget === "production") return environmentTarget;
  const target = pathname.match(/^\/(?:v2\/)?deploy\/(staging|production)\/?$/)?.[1];
  return target && deploymentTargets.includes(target as (typeof deploymentTargets)[number])
    ? target as (typeof deploymentTargets)[number]
    : null;
}

export function versionCounterpartRoute(route: string): string {
  const url = new URL(route, "app://getgo");
  const suffix = `${url.search}${url.hash}`;
  if (url.pathname === "/v2" || url.pathname === "/v2/") return `/development${suffix}`;
  if (url.pathname === "/v2/web" || url.pathname === "/v2/local") return `/development${suffix}`;
  if (url.pathname === "/v2/web/deployment") return `/deploy${suffix}`;
  if (url.pathname === "/v2/configs") return `/settings${suffix}`;
  if (url.pathname === "/v2/topics" || url.pathname === "/v2/topics/content") return `/topics${suffix}`;
  if (url.pathname === "/v2/topics/content-v3" || url.pathname.startsWith("/v2/topics/content-v3/")) return `/topics${suffix}`;
  if (url.pathname.startsWith("/v2/topics/content/")) return `/topics${url.pathname.slice("/v2/topics/content".length)}${suffix}`;
  if (url.pathname === "/v2/topics/access") return `/topics${suffix}`;
  if (url.pathname === "/v2/environments/development") return `/deploy/staging${suffix}`;
  if (url.pathname === "/v2/environments/production") return `/deploy/production${suffix}`;
  if (url.pathname === "/v2/ios" || url.pathname === "/v2/android") return `/development${suffix}`;
  if (url.pathname.startsWith("/v2/")) {
    const path = url.pathname.slice(3);
    if (path === "/import/pdf") return `/amc-import${suffix}`;
    if (path === "/import/images") return `/image-pdf${suffix}`;
    return `${path}${suffix}`;
  }
  if (url.pathname === "/amc-import") return `/v2/import/pdf${suffix}`;
  if (url.pathname === "/image-pdf") return `/v2/import/images${suffix}`;
  if (url.pathname === "/settings") return `/v2/configs${suffix}`;
  if (url.pathname === "/development") return `/v2/web${suffix}`;
  if (url.pathname === "/deploy" || url.pathname.startsWith("/deploy/")) return `/v2/web${suffix}`;
  if (url.pathname === "/topics" || url.pathname.startsWith("/topics/")) return `/v2/topics/content${url.pathname.slice("/topics".length)}${suffix}`;
  if (["/development", "/deploy", "/topics", "/access", "/jobs"].some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`)))
    return `/v2${url.pathname}${suffix}`;
  return `/v2${suffix}`;
}
