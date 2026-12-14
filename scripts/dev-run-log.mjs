import { appendFileSync, mkdirSync } from "node:fs"
import path from "node:path"

export function writeDevRunEvent(stage, details = {}) {
  const { GETGO_TOOLS_RUN_ID: runId, GETGO_TOOLS_LAUNCH_LOG: logFile } = process.env
  if (!runId || !logFile) return
  try {
    mkdirSync(path.dirname(logFile), { recursive: true })
    appendFileSync(logFile, JSON.stringify({
      at: new Date().toISOString(), runId, pid: process.pid, stage, details,
    }) + "\n")
  } catch (error) {
    console.error("Could not write GetGo Tools launcher log:", error.message)
  }
}
