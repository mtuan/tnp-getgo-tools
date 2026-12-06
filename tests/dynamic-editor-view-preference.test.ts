import assert from "node:assert/strict";
import test from "node:test";
import {
  rememberedDynamicEditorView,
  rememberDynamicEditorView,
} from "../src/features/quiz-editor/domain/dynamic-editor-view-preference";

test("AI and Code share one global dynamic editor view preference", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });

  assert.equal(rememberedDynamicEditorView("ai"), "ai");
  rememberDynamicEditorView("code");
  assert.equal(rememberedDynamicEditorView("ai"), "code");
  rememberDynamicEditorView("ai");
  assert.equal(rememberedDynamicEditorView("code"), "ai");

  values.set("getgo-tools:preference:dynamic-editor-view:v1", JSON.stringify("invalid"));
  assert.equal(rememberedDynamicEditorView("code"), "code");
});
