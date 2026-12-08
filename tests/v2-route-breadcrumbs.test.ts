import assert from "node:assert/strict";
import test from "node:test";
import { v2RouteBreadcrumbs } from "../src/app/renderer/v2-route-breadcrumbs";

test("V3 fallback breadcrumbs match the complete content folder route", () => {
  assert.deepEqual(v2RouteBreadcrumbs(
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier",
    "Topics",
    "Topics",
  ), [
    { label: "Topics", route: "/v2/topics" },
    { label: "V3", route: "/v2/topics/content-v3" },
    { label: "IKMC", route: "/v2/topics/content-v3/IKMC" },
    { label: "ikmc-main-ecolier", route: "/v2/topics/content-v3/IKMC/ikmc-main-ecolier" },
  ]);
});

test("V3 fallback breadcrumbs stop folder hierarchy before quiz details", () => {
  assert.deepEqual(v2RouteBreadcrumbs(
    "/v2/topics/content-v3/IKMC/ikmc-main-ecolier/quizzes/quiz-2007/q1/static",
    "Topics",
    "Topics",
  ).map(item => item.label), ["Topics", "V3", "IKMC", "ikmc-main-ecolier"]);
});
