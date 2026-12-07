import assert from "node:assert/strict";
import test from "node:test";
import { conversationProcessingTime } from "../src/features/ai/domain/conversation-processing-time.js";

test("conversation processing time uses the persisted job interval", () => {
  assert.equal(conversationProcessingTime(
    "2026-12-07T02:00:00.100Z",
    "2026-12-07T02:00:03.650Z",
  ), 3550);
  assert.equal(conversationProcessingTime(undefined, "2026-12-07T02:00:03.650Z"), undefined);
  assert.equal(conversationProcessingTime("invalid", "2026-12-07T02:00:03.650Z"), undefined);
});
