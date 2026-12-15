import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getGoWebNativeConfig, nativeDeploymentStepDefinitions } from "../src/features/deployment/main/native-deployment-jobs.js";

test("connected iPhone runs use the native iOS run command with device mode", () => {
  assert.deepEqual(
    getGoWebNativeConfig.command("run-device", "ios", "development"),
    { script: "native:run:ios", args: ["development", "--device"] },
  );
});

test("iOS deployment summary and report use the same four real phases", () => {
  assert.deepEqual(nativeDeploymentStepDefinitions("deploy", "ios"), [
    { id: "prepare", label: "Prepare Web and iOS project" },
    { id: "archive", label: "Archive signed iOS app" },
    { id: "export", label: "Export IPA" },
    { id: "upload", label: "Upload to App Store Connect" },
  ]);
});

test("the Capacitor workflow emits structured progress for every iOS deployment phase", () => {
  const source = readFileSync(new URL("../../tnp-getgo-web/scripts/capacitor.mjs", import.meta.url), "utf8");
  for (const phase of ["prepare", "archive", "export", "upload"]) {
    assert.match(source, new RegExp(`nativeProgress\\('${phase}'.*'running'\\)`));
    assert.match(source, new RegExp(`nativeProgress\\('${phase}'.*'completed'\\)`));
  }
});

test("native deployment UI exposes a dedicated connected-iPhone action", () => {
  const source = readFileSync(new URL("../src/features/deployment/components/NativeDeploymentCards.tsx", import.meta.url), "utf8");
  assert.match(source, /onRun\("run-device", component\)/);
  assert.match(source, /copy\.usb/);
  assert.doesNotMatch(source, /onRun\("build", component\)/);
});

test("v2 native cards own the active job state without recent-job history", () => {
  const source = readFileSync(new URL("../src/features/v2/pages/V2NativePage.tsx", import.meta.url), "utf8");
  assert.match(source, /active\?\.component === component && active\.operation === operation && active\.target === target/);
  assert.match(source, /operation: "run-device", target: "development"/);
  assert.match(source, /className="v2-native-progress"/);
  assert.match(source, /<progress max=/);
  assert.doesNotMatch(source, /V2RecentJobs|Recent jobs/);
});

test("embedded data tables defer their outer border to the owning panel", () => {
  const source = readFileSync(new URL("../src/shared/ui/DataTable.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/renderer/styles.css", import.meta.url), "utf8");
  assert.match(source, /embedded \? "ui-data-table-embedded"/);
  assert.match(styles, /\.ui-data-table\.ui-data-table-embedded\s*\{[^}]*border:\s*0;[^}]*border-radius:\s*0;/s);
});
