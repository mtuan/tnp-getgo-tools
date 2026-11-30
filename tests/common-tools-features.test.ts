import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("main window and appearance restore persisted preferences", () => {
  const bootstrap = source("src/app/main/bootstrap.ts");
  const windowState = source("src/shared/main/persisted-window.ts");
  const settings = source("src/features/settings/main/settings.ts");
  assert.match(bootstrap, /createPersistedWindow\("main"/);
  assert.match(bootstrap, /nativeTheme\.themeSource = initialSettings\.appearance/);
  assert.match(bootstrap, /settings\.update\(\{ appearance: source \}\)/);
  assert.match(windowState, /screen\.getAllDisplays\(\)/);
  assert.match(windowState, /getNormalBounds\(\)/);
  assert.match(windowState, /window\.on\("close"/);
  assert.match(settings, /appearance: "system"/);
});

test("renderer-owned disclosure and table preferences are durable", () => {
  const accordion = source("src/shared/ui/Accordion.tsx");
  const table = source("src/shared/ui/DataTable.tsx");
  const sidebar = source("src/app/renderer/SidebarNavigation.tsx");
  assert.match(accordion, /preferenceKey\?: string/);
  assert.match(accordion, /writePreference\(preferenceKey, value\)/);
  assert.match(accordion, /writePreference\(preferenceKey, open\)/);
  assert.match(table, /writePreference\(`\$\{preferenceKey\}:sort`, next\)/);
  assert.match(sidebar, /writePreference\("v2-sidebar-groups"/);
});

test("v2 jobs expose notifications, list navigation, and detail routing", () => {
  const app = source("src/app/renderer/App.tsx");
  const list = source("src/features/jobs/pages/JobsPage.tsx");
  const detail = source("src/features/jobs/pages/JobDetailPage.tsx");
  const notifications = source("src/features/jobs/components/JobsNotificationCenter.tsx");
  assert.match(app, /<JobsNotificationCenter locale=\{settings\.locale\}/);
  assert.match(app, /<JobDetailPage id=\{jobDetailId\}/);
  assert.match(app, /routeBase="\/v2\/jobs"/);
  assert.match(list, /onOpenJob=\{\(job\) => onNavigate\(`/);
  assert.match(detail, /getBackgroundJobs\(\)/);
  assert.match(detail, /retryBackgroundJob/);
  assert.match(detail, /cancelBackgroundJob/);
  assert.match(notifications, /checked-job-statuses/);
  assert.match(notifications, /jobs\.slice\(0, 5\)/);
  assert.match(notifications, /onNavigate\(`\/v2\/jobs\//);
});
