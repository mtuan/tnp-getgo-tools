import assert from "node:assert/strict";
import test from "node:test";
import { v2RouteAncestors, v2RouteBreadcrumbs } from "../src/app/renderer/v2-route-breadcrumbs";

const labels = { development: "Development", content: "Content", firebase: "Firebase", topics: "Topics", quizzes: "Quizzes", sourcePdfs: "Source PDFs", sourceSites: "Source sites", jobs: "Jobs" };

test("V3 fallback breadcrumbs match the complete content folder route", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier", "Topics", labels), [
    { label: "Content" },
    { label: "Quizzes", route: "/v2/topics/content-v3" },
    { label: "IKMC", route: "/v2/topics/content-v3/IKMC" },
    { label: "ikmc-main-ecolier", route: "/v2/topics/content-v3/IKMC/ikmc-main-ecolier" },
  ]);
});

test("V3 fallback breadcrumbs stop folder hierarchy before quiz details", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static", "Topics", labels)
    .map(item => item.label), ["Content", "Quizzes", "IKMC", "ikmc-main-ecolier"]);
});

test("route ancestors follow the sidebar hierarchy", () => {
  const names = (route: string) => v2RouteAncestors(route, labels).map(item => item.label);
  assert.deepEqual(names("/v2"), []);
  assert.deepEqual(names("/v2/topics/source-sites"), []);
  assert.deepEqual(v2RouteAncestors("/v2/topics/source-sites/kangaroo-pakistan", labels), [
    { label: "Source sites", route: "/v2/topics/source-sites" },
  ]);
  assert.deepEqual(names("/v2/topics/source-pdfs"), []);
  assert.deepEqual(names("/v2/topics/source-pdfs/ikmc/2014"), ["Source PDFs", "ikmc"]);
  assert.deepEqual(names("/v2/topics/content-v3/IKMC"), ["Content"]);
  assert.deepEqual(names("/v2/topics/content/math"), ["Topics"]);
  assert.deepEqual(names("/v2/topics/access"), []);
  assert.deepEqual(names("/v2/web"), ["Development"]);
  assert.deepEqual(names("/v2/ios"), ["Development"]);
  assert.deepEqual(names("/v2/android"), ["Development"]);
  assert.deepEqual(names("/v2/environments/production"), ["Firebase"]);
  assert.deepEqual(names("/v2/jobs"), []);
  assert.deepEqual(names("/v2/jobs/abc"), ["Jobs"]);
  assert.deepEqual(names("/v2/configs"), []);
});

test("fallback trail ends with the current page", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/source-sites/kangaroo-pakistan", "Source sites", labels).map(item => item.label),
    ["Source sites", "kangaroo-pakistan"]);
  assert.deepEqual(v2RouteBreadcrumbs("/v2/web", "Web", labels).map(item => item.label), ["Development", "Web"]);
});
