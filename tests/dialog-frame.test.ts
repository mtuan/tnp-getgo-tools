import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("dialog submissions prevent native form navigation before invoking React handlers", async () => {
  const source = await readFile(new URL("../src/shared/ui/DialogFrame.tsx", import.meta.url), "utf8");
  const submit = source.slice(source.indexOf("const submit ="), source.indexOf("const dialog ="));

  assert.ok(submit.indexOf("event.preventDefault();") >= 0);
  assert.ok(submit.indexOf("event.preventDefault();") < submit.indexOf("onSubmit(event);"));
});
