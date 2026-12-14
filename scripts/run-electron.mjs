import { spawn } from "node:child_process"
import electronPath from "electron"
import { writeDevRunEvent } from "./dev-run-log.mjs"

const environment = { ...process.env }
delete environment.ELECTRON_RUN_AS_NODE

const child = spawn(electronPath, ["."], {
  cwd: process.cwd(),
  env: environment,
  stdio: "inherit",
})

const signalListeners = new Map()
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  const listener = () => {
    writeDevRunEvent("Electron launcher received signal", { signal })
    child.kill(signal)
  }
  signalListeners.set(signal, listener)
  process.once(signal, listener)
}

child.once("spawn", () => writeDevRunEvent("Electron spawned", { pid: child.pid }))
child.once("error", error => {
  writeDevRunEvent("Electron failed to spawn", { message: error.message, stack: error.stack })
  console.error(`Could not start Electron: ${error.message}`)
  process.exit(1)
})
child.once("exit", (code, signal) => {
  writeDevRunEvent("Electron exited", { pid: child.pid, code, signal })
  for (const [name, listener] of signalListeners) process.removeListener(name, listener)
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 1)
})
