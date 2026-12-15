import assert from "node:assert/strict";
import test from "node:test";
import { isRouteRedirect } from "../src/app/renderer/route-history";

const quiz = "/v2/topics/content-v3/IKMC/ikmc-main-benjamin/quizzes/ikmc-benjamin-2005";

test("a page rewriting its address before any input is a redirect, so Back skips it", () => {
  assert.equal(isRouteRedirect(`${quiz}?tab=questions`, `${quiz}?tab=static`, false), true);
  assert.equal(isRouteRedirect("/v2/topics", "/v2/topics/content", false), true);
});

test("navigation after a click or key press is a new history entry", () => {
  assert.equal(isRouteRedirect(`${quiz}?tab=static`, `${quiz}?tab=dynamic`, true), false);
  assert.equal(isRouteRedirect("/v2/topics/source-sites/kangaroo-pakistan", `${quiz}?tab=questions`, true), false);
});

test("the same route is never a redirect", () => {
  assert.equal(isRouteRedirect(quiz, quiz, false), false);
});
