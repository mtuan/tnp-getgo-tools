import assert from "node:assert/strict";
import test from "node:test";
import { crumbKey, v2RouteTrail } from "../src/shared/domain/v2-route-breadcrumbs";

const labels = { development: "Development", content: "Content", firebase: "Firebase", system: "System", topics: "Topics", quizzes: "Quizzes", sourcePdfs: "Source PDFs", sourceSites: "Source sites", contests: "Contests", market: "Market preview", jobs: "Jobs", configurations: "Configurations", environments: { development: "Dev", staging: "Staging", production: "Prod" } };
const names = (route: string, title = "Title") => v2RouteTrail(route, title, labels).map(item => item.label);
const routes = (route: string) => v2RouteTrail(route, "Title", labels).map(item => item.route);

test("sidebar pages sit under their section and keep their sidebar label", () => {
  assert.deepEqual(names("/v2", "Dashboard"), ["Dashboard"]);
  assert.deepEqual(names("/v2/web", "Web"), ["Development", "Web"]);
  assert.deepEqual(names("/v2/ios", "iOS"), ["Development", "iOS"]);
  assert.deepEqual(names("/v2/topics/content-v3"), ["Content", "Quizzes"]);
  assert.deepEqual(names("/v2/topics/source-sites"), ["Content", "Source sites"]);
  assert.deepEqual(names("/v2/topics/contests"), ["Content", "Contests"]);
  assert.deepEqual(names("/v2/topics/contests/IKMC"), ["Content", "Contests", "IKMC"]);
  assert.deepEqual(routes("/v2/topics/contests/IKMC"), [undefined, "/v2/topics/contests", "/v2/topics/contests/IKMC"]);
  assert.deepEqual(names("/v2/environments/production?tab=configurations"), ["Firebase", "Prod"]);
  assert.deepEqual(names("/v2/jobs"), ["System", "Jobs"]);
  assert.deepEqual(names("/v2/configs"), ["System", "Configurations"]);
});

test("Content V3: one crumb per folder, then quiz, question and editor, each linking to its level", () => {
  assert.deepEqual(names("/v2/topics/content-v3/IKMC/ikmc-main-ecolier"), ["Content", "Quizzes", "IKMC", "ikmc-main-ecolier"]);
  const trail = v2RouteTrail("/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static", "Static", labels);
  assert.deepEqual(trail.map(item => item.label), ["Content", "Quizzes", "IKMC", "ikmc-main-ecolier", "quiz-2007", "q1", "static"]);
  assert.deepEqual(trail.map(item => item.route), [undefined, "/v2/topics/content-v3", "/v2/topics/content-v3/IKMC",
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier", "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007",
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1", "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static"]);
  assert.equal(trail[4].loading, true);
  assert.equal(trail[3].loading, undefined);
});

test("Content V3: a quiz inside a group links to the group and to itself", () => {
  const group = "/v2/topics/content-v3/MATHX-VN/maths/quizzes/group-1";
  const trail = v2RouteTrail(`${group}/quizzes/de-1/q3/static`, "Static", labels);
  assert.deepEqual(trail.map(item => item.label).slice(-5), ["quizzes", "group-1", "de-1", "q3", "static"]);
  assert.deepEqual(trail.map(item => item.route).slice(-4, -2), [group, `${group}/quizzes/de-1`]);
});

test("Dev and Prod: every folder down to the open quiz preview", () => {
  const route = "/v2/environments/development/IKMC/ikmc-main-benjamin?tab=quizzes&quiz=ikmc-benjamin-2005";
  assert.deepEqual(names(route), ["Firebase", "Dev", "IKMC", "ikmc-main-benjamin", "ikmc-benjamin-2005"]);
  assert.deepEqual(routes(route).slice(1, 4), [
    "/v2/environments/development?tab=quizzes",
    "/v2/environments/development/IKMC?tab=quizzes",
    "/v2/environments/development/IKMC/ikmc-main-benjamin?tab=quizzes",
  ]);
  // Without a quiz, the folder is the page.
  assert.deepEqual(names("/v2/environments/production/IKMC?tab=quizzes"), ["Firebase", "Prod", "IKMC"]);
  // A configuration's editor sits below the Configurations tab.
  assert.deepEqual(names("/v2/environments/development/sale-events?tab=configurations"), ["Firebase", "Dev", "sale-events"]);
  assert.equal(routes("/v2/environments/development/sale-events?tab=configurations")[1], "/v2/environments/development?tab=configurations");
});

test("other content pages follow the same shape", () => {
  assert.deepEqual(names("/v2/topics/source-pdfs/ikmc/2014"), ["Content", "Source PDFs", "ikmc", "2014"]);
  assert.deepEqual(names("/v2/topics/source-sites/kangaroo-pakistan"), ["Content", "Source sites", "kangaroo-pakistan"]);
  assert.deepEqual(names("/v2/topics/content/math/quizzes/q-1"), ["Content", "Topics", "math", "q-1"]);
  assert.deepEqual(names("/v2/jobs/abc"), ["System", "Jobs", "abc"]);
});

test("pages name crumbs by route in any form", () => {
  assert.equal(crumbKey("/v2/topics/content-v3/Kangaroo%20Math/x?tab=questions"), "/v2/topics/content-v3/Kangaroo Math/x");
  assert.equal(crumbKey("/v2/topics/content-v3/Kangaroo Math/x/"), "/v2/topics/content-v3/Kangaroo Math/x");
  const trail = v2RouteTrail("/v2/environments/development/IKMC?tab=quizzes&quiz=abc", "Title", labels);
  assert.equal(trail.at(-1)?.key, "/v2/environments/development/IKMC?quiz=abc");
  assert.equal(trail.at(-2)?.key, crumbKey("/v2/environments/development/IKMC"));
});
