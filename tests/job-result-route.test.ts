import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { BackgroundJob, BackgroundJobKind } from "../src/shared/domain/models.js";
import { jobResultRoute } from "../src/features/jobs/domain/job-result-route.js";

const ipcSource = readFileSync(new URL("../src/features/jobs/main/background-jobs-ipc.ts", import.meta.url), "utf8");
const detailSource = readFileSync(new URL("../src/features/jobs/pages/JobDetailPage.tsx", import.meta.url), "utf8");
const modelsSource = readFileSync(new URL("../src/shared/domain/models.ts", import.meta.url), "utf8");

const base = (kind: BackgroundJobKind, extra: Partial<BackgroundJob> = {}): BackgroundJob => ({
  id: "job", kind, name: "Job", description: "", status: "completed", completed: 1, total: 1,
  createdAt: "2026-12-19T00:00:00.000Z", cancellable: false, retryable: false, ...extra,
});

test("rule: every job kind has a View result route", () => {
  const kinds = /export type BackgroundJobKind = ([^;]+);/.exec(modelsSource)![1].match(/"([a-z-]+)"/g)!.map(kind => kind.slice(1, -1));
  assert.ok(kinds.length >= 7);
  for (const kind of kinds) for (const status of ["completed", "failed", "cancelled"] as const) {
    const route = jobResultRoute(base(kind as BackgroundJobKind, { status }));
    assert.match(route, /^\/[a-z0-9]/, `${kind} (${status}) has no View result`);
    assert.doesNotMatch(route, /^\/(v2\/)?jobs/, `${kind} View result points back at the jobs pages`);
  }
});

test("the jobs snapshot gives every job its View result, and the job page always shows it", () => {
  assert.match(ipcSource, /\.map\(withJobResultRoute\)[\s\S]*?\.sort\(/);
  assert.match(detailSource, /\{job\.route && <ui\.Button[^>]*>[\s\S]{0,120}copy\.viewResult/);
});

test("a single-PDF archive import links to the quiz it saved", () => {
  const quiz = "/v2/topics/content-v3/MATHX-VN/mathx-vn-main/quizzes/mathx-vn-tuyen-tap?tab=questions";
  const job = base("ai-question", { aiOperation: "archive-v3-import", report: {
    operation: "run", component: "ai-question", startedAt: "", items: [],
    steps: [{ id: "sources/a.pdf", label: "a", status: "completed", details: [], resultRoute: quiz }],
  } });
  assert.equal(jobResultRoute(job), quiz);
});

test("an import of several PDFs links to the folder they share, else the source PDFs", () => {
  const step = (resultRoute?: string) => ({ id: resultRoute ?? "x", label: "x", status: "completed" as const, details: [], resultRoute });
  const report = (...routes: Array<string | undefined>) => ({ operation: "run" as const, component: "ai-question" as const, startedAt: "", items: [], steps: routes.map(step) });
  assert.equal(jobResultRoute(base("ai-question", { aiOperation: "archive-v3-import", report: report(
    "/v2/topics/content-v3/MATHX-VN/main/quizzes/a?tab=questions", "/v2/topics/content-v3/MATHX-VN/main/quizzes/b?tab=questions") })),
  "/v2/topics/content-v3/MATHX-VN/main");
  assert.equal(jobResultRoute(base("ai-question", { aiOperation: "archive-v3-import", status: "failed", report: report(undefined) })),
    "/v2/topics/source-pdfs");
});

test("a job route on the jobs pages is replaced by the page of what it touched", () => {
  assert.equal(jobResultRoute(base("source-pdf-sync", { route: "/jobs" })), "/v2/topics/source-pdfs");
  assert.equal(jobResultRoute(base("deploy", { component: "mobile-ios", target: "staging" })), "/v2/ios");
  assert.equal(jobResultRoute(base("deploy", { component: "release", target: "production" })), "/v2/environments/production");
});

test("a source site job links to its site's page; several sites keep the list of sites", () => {
  const scan = (scanSiteIds: string[]) => jobResultRoute({ ...base("source-pdf-sync", { route: "/v2/topics/source-sites" }), scanSiteIds });
  assert.equal(scan(["mathx-vn"]), "/v2/topics/source-sites/mathx-vn");
  assert.equal(scan(["mathx-vn", "toanolympic-vn"]), "/v2/topics/source-sites");
  assert.equal(jobResultRoute({ ...base("source-pdf-sync", { route: "/v2/topics/source-sites/toanolympic-vn" }), download: { siteId: "toanolympic-vn" } }),
    "/v2/topics/source-sites/toanolympic-vn");
});
