import assert from "node:assert/strict";
import test from "node:test";
import { v2RouteAncestors, v2RouteBreadcrumbs } from "../src/app/renderer/v2-route-breadcrumbs";

const labels = { development: "Development", content: "Content", firebase: "Firebase", system: "System", topics: "Topics", quizzes: "Quizzes", sourcePdfs: "Source PDFs", sourceSites: "Source sites", jobs: "Jobs", dev: "Dev", prod: "Prod" };

test("V3 fallback breadcrumbs match the complete content folder route", () => {
  assert.deepEqual(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier", "Topics", labels), [
    { label: "Content" },
    { label: "Quizzes", route: "/v2/topics/content-v3" },
    { label: "IKMC", route: "/v2/topics/content-v3/IKMC" },
    { label: "ikmc-main-ecolier", route: "/v2/topics/content-v3/IKMC/ikmc-main-ecolier" },
  ]);
});

test("V3 fallback breadcrumbs stop folder hierarchy before quiz details, with a loading crumb for the quiz", () => {
  const crumbs = v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static", "Topics", labels);
  assert.deepEqual(crumbs.map(item => item.label), ["Content", "Quizzes", "IKMC", "ikmc-main-ecolier", ""]);
  assert.equal(crumbs.at(-1)?.loading, true);
  assert.equal(v2RouteBreadcrumbs("/v2/topics/content-v3/IKMC", "Topics", labels).some(item => item.loading), false);
});

test("every route follows one rule: sidebar section, sidebar page, sub-pages", () => {
  const names = (route: string) => v2RouteAncestors(route, labels).map(item => item.label);
  assert.deepEqual(names("/v2"), []);
  // Sidebar pages sit under their section, whatever the section.
  assert.deepEqual(names("/v2/web"), ["Development"]);
  assert.deepEqual(names("/v2/ios"), ["Development"]);
  assert.deepEqual(names("/v2/android"), ["Development"]);
  assert.deepEqual(names("/v2/topics/content-v3"), ["Content"]);
  assert.deepEqual(names("/v2/topics/source-sites"), ["Content"]);
  assert.deepEqual(names("/v2/environments/production"), ["Firebase"]);
  assert.deepEqual(names("/v2/jobs"), ["System"]);
  assert.deepEqual(names("/v2/configs"), ["System"]);
  // Below a sidebar page, that page becomes a link.
  assert.deepEqual(v2RouteAncestors("/v2/topics/source-sites/kangaroo-pakistan", labels), [
    { label: "Content" },
    { label: "Source sites", route: "/v2/topics/source-sites" },
  ]);
  assert.deepEqual(names("/v2/jobs/abc"), ["System", "Jobs"]);
  // Content V3 folders on the Dev and Prod pages follow their content path.
  assert.deepEqual(v2RouteAncestors("/v2/environments/development/IKMC/cadet?tab=quizzes", labels), [
    { label: "Firebase" },
    { label: "Dev", route: "/v2/environments/development?tab=quizzes" },
    { label: "IKMC", route: "/v2/environments/development/IKMC?tab=quizzes" },
  ]);
  assert.deepEqual(v2RouteBreadcrumbs("/v2/environments/production/IKMC?tab=quizzes", "Prod", labels).map(item => item.label), ["Firebase", "Prod", "IKMC"]);
  assert.deepEqual(v2RouteAncestors("/v2/environments/development/sale-events?tab=configurations", labels), [
    { label: "Firebase" },
    { label: "Dev", route: "/v2/environments/development?tab=configurations" },
  ]);
  // A tab is the page itself.
  assert.deepEqual(v2RouteBreadcrumbs("/v2/environments/production?tab=configurations", "Prod", labels).map(item => item.label), ["Firebase", "Prod"]);
  // Pages kept off the sidebar follow the same shape.
  assert.deepEqual(names("/v2/topics/source-pdfs"), ["Content"]);
  assert.deepEqual(names("/v2/topics/source-pdfs/ikmc/2014"), ["Content", "Source PDFs", "ikmc"]);
  assert.deepEqual(names("/v2/topics/content/math"), ["Content", "Topics"]);
  assert.deepEqual(names("/v2/topics/access"), ["Content"]);
});

test("Quizzes and Source sites read the same way", () => {
  const trail = (route: string, title: string) => v2RouteBreadcrumbs(route, title, labels).map(item => item.label);
  assert.deepEqual(trail("/v2/topics/content-v3", "Quizzes"), ["Content", "Quizzes"]);
  assert.deepEqual(trail("/v2/topics/source-sites", "Source sites"), ["Content", "Source sites"]);
  assert.deepEqual(trail("/v2/topics/source-sites/kangaroo-pakistan", "Source sites"), ["Content", "Source sites", "kangaroo-pakistan"]);
  assert.deepEqual(trail("/v2/web", "Web"), ["Development", "Web"]);
});
