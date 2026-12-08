export type V2RouteBreadcrumb = { label: string; route?: string };

export function v2RouteBreadcrumbs(route: string, defaultLabel: string, topicsLabel: string): V2RouteBreadcrumb[] {
  const pathname = new URL(route, "app://getgo").pathname;
  const prefix = "/v2/topics/content-v3";
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return [{ label: defaultLabel }];
  const raw = pathname.slice(prefix.length).split("/").filter(Boolean);
  const marker = raw.indexOf("quizzes");
  const folders = raw.slice(0, marker >= 0 ? marker : raw.length).map(decodeURIComponent);
  return [
    { label: topicsLabel, route: "/v2/topics" },
    { label: "V3", route: prefix },
    ...folders.map((label, index) => ({
      label,
      route: `${prefix}/${folders.slice(0, index + 1).map(encodeURIComponent).join("/")}`,
    })),
  ];
}
