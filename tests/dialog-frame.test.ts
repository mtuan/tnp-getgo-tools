import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("dialog submissions prevent native form navigation before invoking React handlers", async () => {
  const source = await readFile(new URL("../src/shared/ui/DialogFrame.tsx", import.meta.url), "utf8");
  const submit = source.slice(source.indexOf("const submit ="), source.indexOf("const dialog ="));

  assert.ok(submit.indexOf("event.preventDefault();") >= 0);
  assert.ok(submit.indexOf("event.preventDefault();") < submit.indexOf("onSubmit(event);"));
});

test("dialog mask stays separate from the interactive surface and keeps its blur", async () => {
  const source = await readFile(new URL("../src/shared/ui/DialogFrame.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../src/renderer/styles.css", import.meta.url), "utf8");

  assert.match(source, /className="crud-layer"/);
  assert.doesNotMatch(source, /ensureDialogBackdrop|warmUpDialogs|is-ready/);
  assert.match(styles, /\.crud-dialog\s*\{[^}]*animation: drawer-in 0\.35s/s);
  assert.match(styles, /\.crud-dialog\.presentation-modal,\s*\.processing-overlay-card\s*\{[^}]*animation: modal-in/s);
  assert.doesNotMatch(styles, /\.crud-backdrop\.presentation-modal > \.crud-dialog\s*\{[^}]*animation:/s);
  assert.match(styles, /\.crud-backdrop\s*\{[^}]*pointer-events:\s*auto/s);
  assert.match(styles, /\.crud-backdrop\s*\{[^}]*backdrop-filter: blur\(4px\)/s);
  assert.doesNotMatch(styles, /\.crud-dialog\.presentation-modal\s*\{[^}]*box-shadow:[^;]*\b80px/s);
});
