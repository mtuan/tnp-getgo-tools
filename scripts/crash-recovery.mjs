import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

/** Signals the system sends to a process that broke. SIGTERM, SIGINT, SIGHUP and SIGKILL are someone stopping Tools. */
const CRASH_SIGNALS = new Set(["SIGILL", "SIGTRAP", "SIGSEGV", "SIGBUS", "SIGABRT", "SIGFPE", "SIGSYS"])
const PAGE_CRASH_REASONS = new Set(["crashed", "oom", "abnormal-exit", "launch-failed", "integrity-failure"])
export const RESTART_WINDOW_MS = 10 * 60_000
export const MAX_RESTARTS = 3
const LOG_TAIL_LINES = 300

export function isCrash(code, signal, platform = process.platform) {
  if (signal) return CRASH_SIGNALS.has(signal)
  // Windows has no signals: a crash is an exit code such as 0xC0000005.
  return platform === "win32" && code !== null && (code >>> 0) >= 0x80000000
}

/** After MAX_RESTARTS restarts within the window, another crash leaves Tools closed instead of looping. */
export function mayRestart(restartTimes, now) {
  return restartTimes.filter(time => now - time < RESTART_WINDOW_MS).length < MAX_RESTARTS
}

const folderName = (at, name) => `${at.replace(/[:.]/g, "-")}-${name}`

function copyTail(source, target) {
  if (!source || !existsSync(source)) return
  writeFileSync(target, readFileSync(source, "utf8").split("\n").slice(-LOG_TAIL_LINES).join("\n"))
}

function startupLogOf(applicationData, pid) {
  const directory = path.join(applicationData, "startup-logs")
  if (!existsSync(directory)) return
  const name = readdirSync(directory).filter(file => file.startsWith("startup-") && file.endsWith(`-${pid}.jsonl`)).sort().at(-1)
  return name && path.join(directory, name)
}

/** Keeps the facts of one main-process crash in its own folder under crashes/, and returns that folder. */
export function recordCrash({ applicationData, launcherLog, at, pid, code, signal, restarting }) {
  const folder = path.join(applicationData, "crashes", folderName(at, pid))
  mkdirSync(folder, { recursive: true })
  copyTail(launcherLog, path.join(folder, "launcher.jsonl"))
  copyTail(startupLogOf(applicationData, pid), path.join(folder, "startup.jsonl"))
  writeFileSync(path.join(folder, "crash.json"), JSON.stringify({ kind: "main", at, pid, code, signal, restarting }, null, 2))
  return folder
}

/** macOS writes its crash report some seconds after the crash. */
export async function copySystemReport({
  folder, pid, at, timeoutMs = 60_000, pollMs = 2_000,
  reports = path.join(homedir(), "Library", "Logs", "DiagnosticReports"),
}) {
  if (!existsSync(reports)) return false
  const since = Date.parse(at) - 5_000
  const deadline = Date.now() + timeoutMs
  for (;;) {
    for (const name of readdirSync(reports)) {
      if (!name.startsWith("Electron-") || !name.endsWith(".ips")) continue
      const file = path.join(reports, name)
      if (statSync(file).mtimeMs < since || !new RegExp(`"pid"\\s*:\\s*${pid}\\b`).test(readFileSync(file, "utf8"))) continue
      copyFileSync(file, path.join(folder, "report.ips"))
      return true
    }
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, pollMs))
  }
}

/** Page crashes: Tools reloads the page by itself and only writes a line to its startup log. */
export function recordPageCrashes(applicationData, since) {
  const directory = path.join(applicationData, "startup-logs")
  if (!existsSync(directory)) return
  for (const name of readdirSync(directory)) {
    const file = path.join(directory, name)
    if (!name.startsWith("startup-") || statSync(file).mtimeMs < since) continue
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.includes('"Renderer process gone"')) continue
      let event
      try { event = JSON.parse(line) } catch { continue }
      if (event.stage !== "Renderer process gone" || Date.parse(event.at) < since || !PAGE_CRASH_REASONS.has(event.details?.reason)) continue
      const folder = path.join(applicationData, "crashes", folderName(event.at, `${event.pid}-page`))
      if (existsSync(folder)) continue
      mkdirSync(folder, { recursive: true })
      copyTail(file, path.join(folder, "startup.jsonl"))
      writeFileSync(path.join(folder, "crash.json"), JSON.stringify({ kind: "page", at: event.at, pid: event.pid, ...event.details }, null, 2))
    }
  }
}

/** Crash folders nobody has looked into yet. Writing investigated.md in a folder closes it. */
export function pendingCrashes(applicationData) {
  const directory = path.join(applicationData, "crashes")
  if (!existsSync(directory)) return []
  return readdirSync(directory).sort().map(name => path.join(directory, name))
    .filter(folder => existsSync(path.join(folder, "crash.json")) && !existsSync(path.join(folder, "investigated.md")))
}
