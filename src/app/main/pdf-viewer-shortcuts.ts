import { BrowserWindow, type WebContents } from "electron";

const marker = "[GetGo Tools][PDF shortcut] ";
/** Pressed key in the viewer, and the name Electron uses to send it on. */
const shortcutKeys: Record<string, string> = { g: "G", arrowleft: "Left", arrowright: "Right" };

// Runs inside the PDF viewer's own frames.
const listenForShortcut = `(() => {
  if (window.__getgoShortcuts) return;
  window.__getgoShortcuts = true;
  window.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) return;
    const key = event.key.toLowerCase();
    if (!${JSON.stringify(Object.keys(shortcutKeys))}.includes(key)) return;
    // In the viewer's page number box, the arrows move the cursor.
    if (key !== "g" && event.composedPath()[0] instanceof HTMLInputElement) return;
    event.preventDefault();
    console.info(${JSON.stringify(marker)} + key);
  }, true);
})()`;

/**
 * Chromium's PDF viewer is a separate page that keeps every key press while it has focus, and neither the app's page
 * nor "before-input-event" sees them. This passes Cmd+G / Ctrl+G (see useGenerateShortcut)
 * and Cmd+Left/Right / Ctrl+Left/Right (see QuestionNavigator) on to the app's page.
 */
export function forwardPdfViewerShortcuts(contents: WebContents): void {
  if (contents.getType() !== "remote") return;
  contents.on("did-frame-finish-load", () => {
    if (!contents.getURL().startsWith("chrome-extension://")) return;
    for (const frame of contents.mainFrame.framesInSubtree)
      void frame.executeJavaScript(listenForShortcut).catch(() => undefined);
  });
  contents.on("console-message", (event) => {
    if (!event.message.startsWith(marker)) return;
    const keyCode = shortcutKeys[event.message.slice(marker.length)];
    if (!keyCode) return;
    BrowserWindow.getFocusedWindow()?.webContents.sendInputEvent({
      type: "keyDown", keyCode, modifiers: [process.platform === "darwin" ? "meta" : "control"],
    });
  });
}
