import test from "node:test";
import assert from "node:assert/strict";
import { getGoWebRuntimeConfig, getGoWebProductionRuntimeConfig, getGoDesignRuntimeConfig } from "../src/features/deployment/main/local-web-runtime.js";

test("localhost web selects the requested backend environment and remains available to the local network", () => {
  for (const [target, script] of [["development", "dev:getgo:dev"], ["staging", "dev:getgo:staging"], ["production", "dev:getgo:production"]] as const) {
    assert.deepEqual(getGoWebRuntimeConfig.command(target), ["run", script, "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]);
  }
  assert.equal(getGoWebRuntimeConfig.exposeToNetwork, true);
  assert.equal(getGoWebRuntimeConfig.startupTimeoutMs, 10 * 60_000);
  assert.equal(getGoWebRuntimeConfig.url, "https://localhost:5173");
  assert.deepEqual(getGoWebRuntimeConfig.warmCommand, ["run", "warm:dev", "--", "--url", "https://localhost:5173"]);
});

test("the Prod Firebase server has its own port and never starts with another environment", () => {
  assert.equal(getGoWebProductionRuntimeConfig.target, "production");
  assert.equal(getGoWebProductionRuntimeConfig.url, "https://localhost:5175");
  assert.deepEqual(getGoWebProductionRuntimeConfig.command("development"), ["run", "dev:getgo:production", "--", "--host", "0.0.0.0", "--port", "5175", "--strictPort"]);
  assert.notEqual(getGoWebProductionRuntimeConfig.id, getGoWebRuntimeConfig.id);
});

test("design server still does not require Firebase or an environment-specific command", () => {
  assert.equal(getGoDesignRuntimeConfig.requiresFirebaseConfig, false);
  assert.deepEqual(getGoDesignRuntimeConfig.command("production"), getGoDesignRuntimeConfig.command("development"));
});
