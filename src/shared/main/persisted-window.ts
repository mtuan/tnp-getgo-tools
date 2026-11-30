import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions } from "electron";
import fs from "node:fs";
import path from "node:path";

type WindowState = { x?: number; y?: number; width: number; height: number; maximized: boolean };

function readState(key: string, options: BrowserWindowConstructorOptions): WindowState {
  const fallback = { width: Number(options.width) || 1280, height: Number(options.height) || 820, maximized: false };
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), `${key}-window-state.json`), "utf8")) as Partial<WindowState>;
    const width = Math.max(Number(options.minWidth) || 1, Number(saved.width) || fallback.width);
    const height = Math.max(Number(options.minHeight) || 1, Number(saved.height) || fallback.height);
    const x = Number(saved.x); const y = Number(saved.y);
    const visible = Number.isFinite(x) && Number.isFinite(y) && screen.getAllDisplays().some(({ workArea }) =>
      x < workArea.x + workArea.width - 80 && x + width > workArea.x + 80
      && y < workArea.y + workArea.height - 48 && y + height > workArea.y + 48);
    return { ...(visible ? { x, y } : {}), width, height, maximized: saved.maximized === true };
  } catch { return fallback; }
}

/** Creates a window that restores safe on-screen normal bounds and maximized state. */
export function createPersistedWindow(key: string, options: BrowserWindowConstructorOptions): BrowserWindow {
  const state = readState(key, options);
  const window = new BrowserWindow({ ...options, x: state.x, y: state.y, width: state.width, height: state.height });
  if (state.maximized) window.maximize();
  const file = path.join(app.getPath("userData"), `${key}-window-state.json`);
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    if (window.isDestroyed()) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; save(); }, 180); };
  window.on("resize", schedule); window.on("move", schedule); window.on("maximize", schedule); window.on("unmaximize", schedule);
  window.on("close", () => { if (timer) clearTimeout(timer); timer = undefined; save(); });
  return window;
}
