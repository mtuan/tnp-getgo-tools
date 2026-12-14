import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import path from "node:path"
import concurrently from "concurrently"
import { writeDevRunEvent } from "./dev-run-log.mjs"

const applicationData = {
  darwin: path.join(homedir(), "Library", "Application Support"),
  win32: process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"),
}[process.platform] ?? process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config")

const runId = randomUUID()
process.env.GETGO_TOOLS_RUN_ID = runId
process.env.GETGO_TOOLS_LAUNCH_LOG = path.join(
  applicationData, "GetGo Tools", "startup-logs", `launcher-${runId}.jsonl`,
)

writeDevRunEvent("Launcher started")
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  // concurrently also listens for these signals and shuts down its children.
  process.once(signal, () => writeDevRunEvent("Launcher received signal", { signal }))
}

const { commands, result } = concurrently([
  { name: "vite", command: "vite --force --port 5174 --strictPort" },
  { name: "typescript", command: "tsc -p tsconfig.node.json --watch" },
  {
    name: "electron",
    command: "wait-on tcp:5174 file:dist/main/main.js file:dist/preload/preload.cjs && cross-env VITE_DEV_SERVER_URL=http://localhost:5174 node scripts/run-electron.mjs",
  },
], { killOthersOn: ["success", "failure"] })

for (const command of commands) {
  writeDevRunEvent("Command started", { name: command.name, pid: command.pid })
  command.process?.once("exit", (code, signal) => {
    writeDevRunEvent("Command process exited", { name: command.name, code, signal })
  })
  command.error.subscribe(error => writeDevRunEvent("Command failed to spawn", {
    name: command.name, message: error?.message, stack: error?.stack,
  }))
  command.close.subscribe(event => {
    writeDevRunEvent("Command exited", {
      name: command.name, pid: command.pid, exitCode: event.exitCode, killed: event.killed,
    })
  })
}

try {
  await result
} catch {
  process.exitCode = 1
} finally {
  writeDevRunEvent("Launcher finished", { exitCode: process.exitCode ?? 0 })
}
