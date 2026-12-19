import assert from "node:assert/strict";
import test from "node:test";
import { autoResumeDelayMs, autoResumeRetryFloorMs, liveUsageLimitResumeAt, usageLimitResumeAt } from "../src/features/ai/main/usage-limit-auto-resume.js";

const at = (hours: number, minutes = 0, day = 17) => new Date(2026, 11, day, hours, minutes).getTime();

test("resumes two minutes after the reset time Claude Code writes", () => {
  assert.equal(usageLimitResumeAt("Claude Code: You've hit your limit · resets 2:10am (Asia/Saigon)", at(23, 50)), at(2, 10, 18) + autoResumeDelayMs);
  assert.equal(usageLimitResumeAt("Claude Code: 5-hour limit reached · resets 2:10am", at(1, 30, 18)), at(2, 10, 18) + autoResumeDelayMs);
});

test("reads the reset inside a wrapped job error and a Unix time", () => {
  assert.equal(usageLimitResumeAt("Static import failed: Claude AI usage limit reached|1797534600", at(23, 50)), 1797534600 * 1000 + autoResumeDelayMs);
  assert.equal(usageLimitResumeAt("No AI provider is available.\nCodex: CLI could not start\nClaude Code: You've hit your limit · resets 2:10am", at(23, 50)),
    at(2, 10, 18) + autoResumeDelayMs);
});

test("ignores content errors and limits without a reset time", () => {
  assert.equal(usageLimitResumeAt("Question 12 has no answer.", at(23, 50)), undefined);
  assert.equal(usageLimitResumeAt("The choice text limit is 200 characters; it resets at 3pm", at(23, 50)), undefined);
});

test("a stale reset waits at least the retry floor", () => {
  const now = at(2, 30, 18);
  assert.equal(liveUsageLimitResumeAt(`Claude AI usage limit reached|${Math.floor(at(2, 10, 18) / 1000)}`, now), now + autoResumeRetryFloorMs);
  assert.equal(liveUsageLimitResumeAt("Claude Code: You've hit your limit · resets in 30 minutes", now), now + 30 * 60_000 + autoResumeDelayMs);
});
