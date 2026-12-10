import assert from "node:assert/strict";
import test from "node:test";
import { isAiServiceUnavailableError } from "../src/features/ai/main/ai-service-availability.js";

test("recognizes AI quota and availability failures", () => {
  const messages = [
    "HTTP status: 429 Too Many Requests",
    "You have hit your 5-hour usage limit. Try again later.",
    "You've hit your weekly limit",
    "insufficient_quota",
    "The service is temporarily unavailable",
    "OpenAI request could not be completed.\nReason: fetch failed",
    "Claude AI usage limit reached|1765000000",
    "Invalid API key · Please run /login",
    "Failed to authenticate: OAuth session expired and could not be refreshed",
    "OAuth token has expired. Please obtain a new token or refresh your existing token.",
    "API Error: 529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\"}}",
    "Claude Code CLI could not start: spawn claude ENOENT",
    "stream disconnected before completion: error sending request",
  ];
  for (const message of messages)
    assert.equal(isAiServiceUnavailableError(new Error(message)), true, message);
});

test("does not classify question-specific generation failures as service outages", () => {
  const messages = [
    "The generated question does not reproduce the original answer.",
    "OpenAI returned invalid structured output.",
    "Codex CLI did not return a dynamic-question proposal.",
    "Claude Code CLI did not return a valid JSON proposal.",
    "AI returned duplicate code fields.",
  ];
  for (const message of messages)
    assert.equal(isAiServiceUnavailableError(new Error(message)), false, message);
});

test("recognizes an unavailable service through an error cause", () => {
  const cause = new Error("request failed", { cause: new Error("rate_limit_exceeded") });
  assert.equal(isAiServiceUnavailableError(cause), true);
});
