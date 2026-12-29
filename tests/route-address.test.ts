import assert from "node:assert/strict";
import test from "node:test";
import { routeFromAddress } from "../src/app/renderer/route-address.js";

const route = "/v2/topics/content-v3/SEAMO/SEAMO%20X/paper-b/quizzes/paper-b-2019?tab=dynamic&question=5";

test("keeps a plain route, including its query", () => {
  assert.equal(routeFromAddress(route), route);
  assert.equal(routeFromAddress(`  ${route}\n`), route);
});

test("unwraps quotes and getgo-tools links", () => {
  assert.equal(routeFromAddress(`\`${route}\``), route);
  assert.equal(routeFromAddress(`getgo-tools://${route}`), route);
});

test("reads &amp; as &, also when escaped twice", () => {
  assert.equal(routeFromAddress(` ${route.replace("&", "&amp;")} `), route);
  assert.equal(routeFromAddress(route.replace("&", "&amp;amp;")), route);
});

test("leaves an empty address empty", () => {
  assert.equal(routeFromAddress("  "), "");
});
