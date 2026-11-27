import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { FirebaseCliAccessSnapshot } from "../../../shared/domain/models.js";
import { resolveExecutable } from "../../settings/main/startup-environment.js";

const execFileAsync = promisify(execFile);
const environments = ["development", "staging", "production"] as const;

function projectId(environment: typeof environments[number]) {
  return process.env[`GETGO_FIREBASE_${environment.toUpperCase()}_PROJECT_ID`]?.trim() || null;
}

function resultPayload(output: string): unknown {
  const start = output.search(/\{\s*"(?:status|result)"/);
  if (start < 0) return null;
  try { return JSON.parse(output.slice(start)); } catch { return null; }
}

function findEmail(value: unknown): string | null {
  if (typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return value;
  if (Array.isArray(value)) return value.map(findEmail).find(Boolean) ?? null;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.email === "string") return record.email;
    return Object.values(record).map(findEmail).find(Boolean) ?? null;
  }
  return null;
}

function projectIds(value: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (entry: unknown) => {
    if (Array.isArray(entry)) return entry.forEach(visit);
    if (!entry || typeof entry !== "object") return;
    const record = entry as Record<string, unknown>;
    if (typeof record.projectId === "string") ids.add(record.projectId);
    Object.values(record).forEach(visit);
  };
  visit(value);
  return ids;
}

export async function firebaseCliAccess(): Promise<FirebaseCliAccessSnapshot> {
  const npm = await resolveExecutable(process.platform === "win32" ? "npm.cmd" : "npm");
  const projects = environments.map(environment => ({ environment, projectId: projectId(environment), accessible: false }));
  if (!npm) return { installed: false, authenticated: false, accountEmail: null, error: "Node.js and npm are required to run Firebase CLI.", projects };
  try {
    const [login, available] = await Promise.all([
      execFileAsync(npm, ["exec", "--", "firebase", "login:list", "--json"], { env: process.env }),
      execFileAsync(npm, ["exec", "--", "firebase", "projects:list", "--json"], { env: process.env }),
    ]);
    const loginResult = resultPayload(login.stdout);
    const availableResult = resultPayload(available.stdout);
    const accessibleIds = projectIds(availableResult);
    return {
      installed: true,
      authenticated: true,
      accountEmail: findEmail(loginResult),
      error: null,
      projects: projects.map(project => ({ ...project, accessible: Boolean(project.projectId && accessibleIds.has(project.projectId)) })),
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { installed: true, authenticated: false, accountEmail: null, error: message, projects };
  }
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`;

export function openFirebaseCliLogin(cwd: string, reauthenticate = false) {
  const command = `cd ${shellQuote(cwd)} && npm exec -- firebase login${reauthenticate ? " --reauth" : ""}`;
  if (process.platform === "darwin") {
    const script = `tell application "Terminal" to do script "${command.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    spawn("osascript", ["-e", script], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  if (process.platform === "win32") {
    spawn("cmd.exe", ["/c", "start", "", "cmd.exe", "/K", `cd /d "${cwd}" && npm exec -- firebase login${reauthenticate ? " --reauth" : ""}`], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  spawn("x-terminal-emulator", ["-e", "sh", "-lc", command], { detached: true, stdio: "ignore" }).unref();
}
