import assert from "node:assert/strict";
import test from "node:test";
import { competitionQuestionV2Schema, sanitizeContentV2Question } from "../src/features/topics/domain/content-v2.js";
import { contextContent, contextReadableText, contextShownAsImages } from "../src/features/topics/domain/shared-context.js";
import { contextAsText } from "../src/features/ai/main/quiz-context-crops.js";

const crop = "asset:page-001-context-0123456789abcdef.png?size=custom&width=640&height=480";
const context = competitionQuestionV2Schema.parse({
  schemaVersion: 2, id: "ctx-story", order: -0.5, type: "competition-question", kind: "context", status: "pending",
  text: { en: "Story\n![Figure](asset:old.png)\nThe end", vi: "Truyện" }, assets: [], answer: {},
});

test("picture markers of the transcription never reach the text", () => {
  const shown = contextShownAsImages({ ...context, text: { en: "Tatterhood peeps out image:p3-image-2 image:p3-image-3. But up comes a troll." } }, [crop]);
  assert.equal(shown.transcript.en, "Tatterhood peeps out. But up comes a troll.");
});

test("a context shown as a picture keeps its words for the AI and publishes only the picture", () => {
  const shown = competitionQuestionV2Schema.parse(contextShownAsImages(context, [crop]));
  assert.deepEqual(shown.text, { en: "" });
  assert.deepEqual(shown.assets, [crop]);
  assert.deepEqual(shown.transcript, { en: "Story\n\nThe end", vi: "Truyện" });
  assert.deepEqual(contextReadableText(shown), { en: "Story\n\nThe end", vi: "Truyện" });
  assert.equal("transcript" in sanitizeContentV2Question(shown), false);
  assert.doesNotMatch(JSON.stringify(contextContent(shown)), /Story|Truyện/);
  // Compared again by a fix: words back in the text, crop left out.
  const again = contextAsText(shown);
  assert.deepEqual([again.text, again.assets, again.transcript], [{ en: "Story\n\nThe end", vi: "Truyện" }, [], undefined]);
});
