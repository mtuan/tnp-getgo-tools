import { spawn } from "node:child_process";

/**
 * The launcher runs as plain Node (Electron with ELECTRON_RUN_AS_NODE): it starts the command in its own
 * session with output going to the log files, prints its pid and exits at once.
 */
const launcher = `
const { spawn } = require("node:child_process");
const { openSync } = require("node:fs");
const spec = JSON.parse(process.argv[1]);
const child = spawn(spec.executable, spec.args, {
  cwd: spec.cwd, env: spec.env, detached: process.platform !== "win32", windowsHide: true,
  shell: process.platform === "win32" && /\\.(?:cmd|bat)$/i.test(spec.executable),
  stdio: ["ignore", openSync(spec.stdoutFile, "a"), openSync(spec.stderrFile, "a")],
});
child.once("error", (cause) => { process.stderr.write(cause.message); process.exit(1); });
child.once("spawn", () => { process.stdout.write(String(child.pid)); child.unref(); process.exit(0); });
`;

/**
 * Starts a long-running command that is not a descendant of this process: an intermediate launcher starts it
 * and exits, so the command is re-parented to the system. Tools quitting, or a dev launcher killing the Tools
 * process tree, then leaves it running. Resolves with the command's pid.
 */
export function spawnIndependent(spec: { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv; stdoutFile: string; stderrFile: string }): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", launcher, JSON.stringify(spec)], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once("error", reject);
    child.once("close", (code) => {
      const pid = Number(stdout.trim());
      if (code === 0 && Number.isInteger(pid) && pid > 0) resolve(pid);
      else reject(new Error(stderr.trim() || `Could not start ${spec.executable} (launcher exit code ${code ?? "unknown"}).`));
    });
  });
}
