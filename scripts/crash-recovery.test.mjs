import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { copySystemReport, isCrash, mayRestart, pendingCrashes, recordCrash, recordPageCrashes } from "./crash-recovery.mjs"

const at = "2026-12-30T15:27:48.889Z"
const page = (time, reason) => JSON.stringify({ at: time, pid: 7, stage: "Renderer process gone", details: { reason, exitCode: 5 } })

test("only a broken process counts as a crash, not closing or stopping Tools", () => {
  assert.equal(isCrash(null, "SIGILL", "darwin"), true)
  assert.equal(isCrash(null, "SIGTRAP", "darwin"), true)
  for (const signal of ["SIGTERM", "SIGINT", "SIGKILL"]) assert.equal(isCrash(null, signal, "darwin"), false)
  assert.equal(isCrash(0, null, "darwin"), false)
  assert.equal(isCrash(3221225477, null, "win32"), true)
  assert.equal(isCrash(1, null, "win32"), false)
})

test("a crash loop stops after three restarts in ten minutes", () => {
  assert.equal(mayRestart([0, 1_000], 2_000), true)
  assert.equal(mayRestart([0, 1_000, 2_000], 3_000), false)
  assert.equal(mayRestart([0, 1_000, 2_000], 11 * 60_000), true)
})

test("a crash keeps its logs and stays pending until it is investigated", async () => {
  const applicationData = mkdtempSync(path.join(tmpdir(), "getgo-crash-"))
  const logs = path.join(applicationData, "startup-logs")
  const reports = path.join(applicationData, "reports")
  mkdirSync(logs); mkdirSync(reports)
  writeFileSync(path.join(logs, "startup-x-42.jsonl"), "last line")
  writeFileSync(path.join(reports, "Electron-1.ips"), '{"pid" : 420}')
  writeFileSync(path.join(reports, "Electron-2.ips"), '{"pid" : 42}')
  const folder = recordCrash({ applicationData, at, pid: 42, code: null, signal: "SIGILL", restarting: true })
  assert.equal(readFileSync(path.join(folder, "startup.jsonl"), "utf8"), "last line")
  assert.equal(await copySystemReport({ folder, pid: 42, at, reports, timeoutMs: 0 }), true)
  assert.equal(readFileSync(path.join(folder, "report.ips"), "utf8"), '{"pid" : 42}')
  assert.deepEqual(pendingCrashes(applicationData), [folder])
  writeFileSync(path.join(folder, "investigated.md"), "done")
  assert.deepEqual(pendingCrashes(applicationData), [])
})

test("page crashes are recorded once, without old ones or closed pages", () => {
  const applicationData = mkdtempSync(path.join(tmpdir(), "getgo-crash-"))
  mkdirSync(path.join(applicationData, "startup-logs"))
  writeFileSync(path.join(applicationData, "startup-logs", "startup-x-7.jsonl"), [
    page("2026-12-01T00:00:00.000Z", "crashed"), page(at, "killed"), page(at, "crashed"),
  ].join("\n"))
  recordPageCrashes(applicationData, Date.parse("2026-12-30T00:00:00Z"))
  recordPageCrashes(applicationData, Date.parse("2026-12-30T00:00:00Z"))
  const pending = pendingCrashes(applicationData)
  assert.equal(pending.length, 1)
  assert.ok(existsSync(path.join(pending[0], "startup.jsonl")))
})
