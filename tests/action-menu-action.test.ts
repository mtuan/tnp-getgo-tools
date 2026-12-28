import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionMenu } from "../src/shared/ui/ActionMenu";
import { ActionMenuAction } from "../src/shared/ui/ActionMenuAction";
import { rememberAiColumnCollapsed, rememberedAiColumnCollapsed } from "../src/features/quiz-editor/domain/dynamic-editor-view-preference";

const action = createElement(ActionMenuAction, { label: "Note", icon: null, attention: true, className: "is-ignored", onSelect: () => undefined });

test("a header action is a button on its own and leaves only its state behind a closed menu", () => {
  assert.match(renderToStaticMarkup(action), /<button[^>]*aria-label="Note"/);
  const closed = renderToStaticMarkup(createElement(ActionMenu, { iconButton: true, label: "More actions" }, action));
  assert.equal(closed.match(/<button/g)?.length, 1);
  assert.match(closed, /aria-label="More actions"/);
  assert.match(closed, /<span hidden="" class="ui-action-menu-state has-attention is-ignored">/);
});

test("the AI column's collapsed state is remembered", () => {
  const stored = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value),
  } });
  try {
    assert.equal(rememberedAiColumnCollapsed(), false);
    rememberAiColumnCollapsed(true);
    assert.equal(rememberedAiColumnCollapsed(), true);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
