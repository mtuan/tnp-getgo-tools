import { BrowserWindow, type WebContents } from "electron";

const marker = "[GetGo Tools][PDF shortcut] generate";

// Runs inside the PDF viewer's own frames.
const listenForShortcut = `(() => {
  if (window.__getgoShortcuts) return;
  window.__getgoShortcuts = true;
  window.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat || event.key.toLowerCase() !== "g") return;
    event.preventDefault();
    console.info(${JSON.stringify(marker)});
  }, true);
})()`;

/**
 * Chromium's PDF viewer is a separate page that keeps every key press while it has focus, and neither the app's page
 * nor "before-input-event" sees them. This passes Cmd+G / Ctrl+G on to the app's page (see useGenerateShortcut).
 */
export function forwardPdfViewerShortcuts(contents: WebContents): void {
  if (contents.getType() !== "remote") return;
  contents.on("did-frame-finish-load", () => {
    if (!contents.getURL().startsWith("chrome-extension://")) return;
    for (const frame of contents.mainFrame.framesInSubtree)
      void frame.executeJavaScript(listenForShortcut).catch(() => undefined);
  });
  contents.on("console-message", (event) => {
    if (event.message !== marker) return;
    BrowserWindow.getFocusedWindow()?.webContents.sendInputEvent({
      type: "keyDown", keyCode: "G", modifiers: [process.platform === "darwin" ? "meta" : "control"],
    });
  });
}
