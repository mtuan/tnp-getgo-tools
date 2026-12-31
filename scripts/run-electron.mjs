import { spawn } from "node:child_process"
import electronPath from "electron"
import { toolsApplicationData } from "./app-data.mjs"
import { copySystemReport, isCrash, mayRestart, recordCrash } from "./crash-recovery.mjs"
import { writeDevRunEvent } from "./dev-run-log.mjs"

const RESTART_DELAY_MS = 1_000
const environment = { ...process.env }
delete environment.ELECTRON_RUN_AS_NODE

let child
let stopSignal
let restartTimer
const restartTimes = []

const signalListeners = new Map()
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  const listener = () => {
    writeDevRunEvent("Electron launcher received signal", { signal })
    stopSignal = signal
    if (restartTimer) {
      clearTimeout(restartTimer)
      finish(null, signal)
    } else child.kill(signal)
  }
  signalListeners.set(signal, listener)
  process.once(signal, listener)
}

function finish(code, signal) {
  for (const [name, listener] of signalListeners) process.removeListener(name, listener)
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 1)
}

/** Reopens Tools after a crash. Closing it or stopping it from outside ends the launcher, as before. */
function keepCrash(pid, code, signal, restarting) {
  try {
    const at = new Date().toISOString()
    const folder = recordCrash({
      applicationData: toolsApplicationData, launcherLog: process.env.GETGO_TOOLS_LAUNCH_LOG,
      at, pid, code, signal, restarting,
    })
    writeDevRunEvent("Electron crashed", { pid, code, signal, restarting, folder })
    return copySystemReport({ folder, pid, at })
      .catch(error => console.error("Could not copy the system crash report:", error.message))
  } catch (error) {
    console.error("Could not record the GetGo Tools crash:", error.message)
  }
}

function start() {
  restartTimer = undefined
  child = spawn(electronPath, ["."], { cwd: process.cwd(), env: environment, stdio: "inherit" })
  const { pid } = child
  child.once("spawn", () => writeDevRunEvent("Electron spawned", { pid }))
  child.once("error", error => {
    writeDevRunEvent("Electron failed to spawn", { message: error.message, stack: error.stack })
    console.error(`Could not start Electron: ${error.message}`)
    process.exit(1)
  })
  child.once("exit", async (code, signal) => {
    writeDevRunEvent("Electron exited", { pid, code, signal })
    if (stopSignal || !isCrash(code, signal)) return finish(code, signal)
    const now = Date.now()
    const restarting = mayRestart(restartTimes, now)
    if (restarting) {
      restartTimes.push(now)
      restartTimer = setTimeout(start, RESTART_DELAY_MS)
    }
    const kept = keepCrash(pid, code, signal, restarting)
    if (restarting) return
    console.error("GetGo Tools keeps crashing and stays closed. Its crash logs are in the crashes folder.")
    await kept
    finish(1, null)
  })
}

start()
