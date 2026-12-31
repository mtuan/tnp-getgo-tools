// Prints the crash folders nobody has looked into yet and exits; waits for one when there is none.
// Claude runs this in the background, so that its exit is the alert. --now checks once without waiting.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { toolsApplicationData } from "./app-data.mjs"
import { pendingCrashes, recordPageCrashes } from "./crash-recovery.mjs"

const POLL_MS = 5_000
const REPORT_WAIT_MS = 70_000
const crashes = path.join(toolsApplicationData, "crashes")
const sinceFile = path.join(crashes, "watch-since.txt")
mkdirSync(crashes, { recursive: true })
if (!existsSync(sinceFile)) writeFileSync(sinceFile, new Date().toISOString())
let since = Date.parse(readFileSync(sinceFile, "utf8"))

for (;;) {
  const scanStarted = Date.now()
  recordPageCrashes(toolsApplicationData, since)
  since = Math.max(since, scanStarted - 60_000)
  const pending = pendingCrashes(toolsApplicationData)
  if (pending.length) {
    const newest = JSON.parse(readFileSync(path.join(pending.at(-1), "crash.json"), "utf8"))
    // Give macOS time to add its own report to the newest folder.
    const age = Date.now() - Date.parse(newest.at)
    if (process.platform === "darwin" && newest.kind === "main" && age < REPORT_WAIT_MS && !existsSync(path.join(pending.at(-1), "report.ips"))) {
      await new Promise(resolve => setTimeout(resolve, POLL_MS))
      continue
    }
    console.log(pending.join("\n"))
    break
  }
  if (process.argv.includes("--now")) break
  await new Promise(resolve => setTimeout(resolve, POLL_MS))
}
