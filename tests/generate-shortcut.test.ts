import assert from "node:assert/strict";
import test from "node:test";
import { isGenerateShortcut, withGenerateShortcut } from "../src/shared/ui/generate-shortcut";

const key = { key: "g", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

test("Cmd+G and Ctrl+G ask for another version, find previous and a plain G do not", () => {
  assert.equal(isGenerateShortcut({ ...key, metaKey: true }), true);
  assert.equal(isGenerateShortcut({ ...key, key: "G", ctrlKey: true }), true);
  assert.equal(isGenerateShortcut({ ...key, metaKey: true, shiftKey: true }), false);
  assert.equal(isGenerateShortcut(key), false);
});

test("the tooltip shows the computer's own keys", () => {
  assert.equal(withGenerateShortcut("Tạo câu hỏi khác", "MacIntel"), "Tạo câu hỏi khác (⌘G)");
  assert.equal(withGenerateShortcut("Tạo câu hỏi khác", "Win32"), "Tạo câu hỏi khác (Ctrl+G)");
});
