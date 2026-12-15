import assert from "node:assert/strict";
import test from "node:test";
import { v2RouteAncestors, v2RouteBreadcrumbs } from "../src/app/renderer/v2-route-breadcrumbs";

const labels = { web: "Web", firebase: "Firebase", topics: "Topics", sourcePdfs: "Source PDFs", sourceSites: "Source sites", jobs: "Jobs" };

test("V3 fallback breadcrumbs match the complete content folder route", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier", "Topics", labels), [
    { label: "Topics", route: "/v2/topics" },
    { label: "V3", route: "/v2/topics/content-v3" },
    { label: "IKMC", route: "/v2/topics/content-v3/IKMC" },
    { label: "ikmc-main-ecolier", route: "/v2/topics/content-v3/IKMC/ikmc-main-ecolier" },
  ]);
});

test("V3 fallback breadcrumbs stop folder hierarchy before quiz details", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static", "Topics", labels)
    .map(item => item.label), ["Topics", "V3", "IKMC", "ikmc-main-ecolier"]);
});

test("route ancestors follow the sidebar hierarchy", () => {
  const names = (route: string) => v2RouteAncestors(route, labels).map(item => item.label);
  assert.deepEqual(names("/v2"), []);
  assert.deepEqual(names("/v2/topics/source-sites"), ["Topics"]);
  assert.deepEqual(v2RouteAncestors("/v2/topics/source-sites/kangaroo-pakistan", labels), [
    { label: "Topics", route: "/v2/topics" }, { label: "Source sites", route: "/v2/topics/source-sites" },
  ]);
  assert.deepEqual(names("/v2/topics/source-pdfs"), ["Topics"]);
  assert.deepEqual(names("/v2/topics/source-pdfs/ikmc/2014"), ["Topics", "Source PDFs", "ikmc"]);
  assert.deepEqual(names("/v2/topics/content-v3/IKMC"), ["Topics"]);
  assert.deepEqual(names("/v2/topics/access"), ["Topics"]);
  assert.deepEqual(names("/v2/local"), ["Web"]);
  assert.deepEqual(names("/v2/web/deployment"), ["Web"]);
  assert.deepEqual(names("/v2/environments/production"), ["Firebase"]);
  assert.deepEqual(names("/v2/jobs"), []);
  assert.deepEqual(names("/v2/jobs/abc"), ["Jobs"]);
  assert.deepEqual(names("/v2/configs"), []);
});

test("fallback trail ends with the current page", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/source-sites/kangaroo-pakistan", "Source sites", labels).map(item => item.label),
    ["Topics", "Source sites", "kangaroo-pakistan"]);
  assert.deepEqual(v2RouteBreadcrumbs("/v2/local", "Local", labels).map(item => item.label), ["Web", "Local"]);
});
