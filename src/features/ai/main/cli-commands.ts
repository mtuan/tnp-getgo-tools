import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AiCliProviderId } from "../../../shared/domain/ai-cli-provider.js";

const commandNames: Record<AiCliProviderId, string> = { codex: "codex", "claude-code": "claude" };

/** The Claude Code CLI kept up to date by the Claude desktop app. It shares the command-line sign-in. */
const claudeDesktopCommand = () =>
  path.join(os.homedir(), "Library/Application Support/Claude/claude-code-fixed/a/claude.app/Contents/MacOS/claude");

/** Install locations used when the CLI is not on PATH, such as the Codex CLI bundled inside the ChatGPT app. */
function knownLocations(provider: AiCliProviderId): string[] {
  const home = os.homedir();
  return provider === "codex"
    ? [
        "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
        "/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex",
        "/opt/homebrew/bin/codex", "/usr/local/bin/codex", path.join(home, ".local/bin/codex"),
      ]
    : [
        path.join(home, ".claude/local/claude"), path.join(home, ".local/bin/claude"),
        "/opt/homebrew/bin/claude", "/usr/local/bin/claude", claudeDesktopCommand(),
      ];
}

const executable = (file: string) => fs.access(file, fs.constants.X_OK).then(() => true, () => false);

/** Returns the executable for a provider, or undefined when it is not installed. */
export async function findCliCommand(provider: AiCliProviderId): Promise<string | undefined> {
  const name = commandNames[provider];
  const directories = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const candidate of [...directories.map(directory => path.join(directory, name)), ...knownLocations(provider)]) {
    if (await executable(candidate)) return candidate;
  }
  return undefined;
}

const helpTexts = new Map<string, Promise<string>>();

/** Whether an installed CLI lists an option in its own help. Read once per Tools run. */
export async function cliSupports(provider: AiCliProviderId, option: string, subcommand: string[] = []): Promise<boolean> {
  const command = await cliCommand(provider);
  const key = [command, ...subcommand].join(" ");
  let text = helpTexts.get(key);
  if (!text) {
    text = new Promise<string>(resolve => {
      const child = spawn(command, [...subcommand, "--help"], { stdio: ["ignore", "pipe", "ignore"], env: cliEnvironment() });
      let help = "";
      const timer = setTimeout(() => child.kill("SIGTERM"), 10_000);
      child.stdout.on("data", (chunk: Buffer) => { help += chunk.toString(); });
      child.on("error", () => { clearTimeout(timer); resolve(""); });
      child.on("close", () => { clearTimeout(timer); resolve(help); });
    });
    helpTexts.set(key, text);
  }
  return (await text).includes(option);
}

/** The command to spawn; falls back to the bare name so a missing CLI still reports "could not start". */
export async function cliCommand(provider: AiCliProviderId): Promise<string> {
  return await findCliCommand(provider) ?? commandNames[provider];
}

/**
 * The environment for spawned CLIs. Drops variables a parent Claude Code session may have leaked into Tools, which
 * would otherwise make the child act as part of that session instead of using its own sign-in.
 */
export function cliEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  const inheritedFromClaude = Boolean(environment.CLAUDE_CODE_ENTRYPOINT || environment.CLAUDECODE);
  for (const key of Object.keys(environment)) {
    if (/^(?:CLAUDECODE$|CLAUDE_)/.test(key) || (inheritedFromClaude && key === "ANTHROPIC_BASE_URL")) delete environment[key];
  }
  return environment;
}

/** Runs a short, non-interactive CLI command and returns its exit code and output. */
export function runCliCommand(command: string, args: string[], timeoutMs = 10_000): Promise<{ code: number | null; output: string }> {
  return new Promise(resolve => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: cliEnvironment() });
    let output = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, output }); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, output }); });
  });
}

/** Claude Code 2.1 added `claude auth status` and `claude auth login`; older releases only have the /login slash command. */
const supportsAuthCommand = (version: string) => {
  const match = version.match(/(\d+)\.(\d+)\.\d+/);
  return Boolean(match && (Number(match[1]) > 2 || (Number(match[1]) === 2 && Number(match[2]) >= 1)));
};

/** Version checks are cached per binary and update time, because each Claude Code start can take seconds. */
const authSupport = new Map<string, Promise<boolean>>();

async function hasAuthCommand(command: string): Promise<boolean> {
  const stat = await fs.stat(command).catch(() => undefined);
  if (!stat) return false;
  const key = `${command}:${stat.mtimeMs}`;
  if (!authSupport.has(key)) authSupport.set(key, runCliCommand(command, ["--version"], 20_000).then(result => supportsAuthCommand(result.output)));
  return authSupport.get(key)!;
}

/** A Claude Code CLI that offers `auth status` and `auth login`, preferring the one Tools runs jobs with. */
export async function findClaudeAuthCommand(): Promise<string | undefined> {
  const candidates = [await findCliCommand("claude-code"), claudeDesktopCommand()].filter((value): value is string => Boolean(value));
  for (const candidate of [...new Set(candidates)]) {
    if (await executable(candidate) && await hasAuthCommand(candidate)) return candidate;
  }
  return undefined;
}
