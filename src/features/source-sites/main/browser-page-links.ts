import { BrowserWindow, session as electronSession } from "electron";
import type { RenderedLink } from "../domain/source-sites.js";

export type RenderPageLinks = (url: string, revealClick?: string) => Promise<RenderedLink[]>;
/** Fetches a file; throws "<url>: HTTP <status>" when the site answers with an error. */
export type DownloadFetch = (url: string) => Promise<Response>;

/** The session of the hidden scan windows. Tools' own: nothing is copied from the person's browser. */
const partition = "source-site-scan";

/**
 * Downloads through Tools' own hidden browser session, the one that reads "browser" pages, with that session's
 * own user agent and the cookies the site gave it while it was read. Headers are left as Chromium sends them.
 */
export const sessionFetch: DownloadFetch = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await electronSession.fromPartition(partition).fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } catch (cause) {
    throw new Error(`${url}: ${cause instanceof Error ? (cause.name === "AbortError" ? "timed out" : cause.message) : String(cause)}`);
  } finally { clearTimeout(timer); }
};

const loadTimeoutMs = 45_000;

/**
 * Runs in the page: waits until its link count stops changing, clicks the buttons whose text matches
 * `reveal`, waits again, then returns every link with the text of its card and of the section that holds it.
 */
const collectScript = (reveal: string | undefined) => `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const settle = async () => {
    let last = -1, stable = 0;
    for (let i = 0; i < 40 && stable < 3; i += 1) {
      await sleep(500);
      const count = document.querySelectorAll("a[href]").length;
      stable = count === last ? stable + 1 : 0;
      last = count;
    }
  };
  await settle();
  const reveal = ${JSON.stringify(reveal ?? null)};
  if (reveal) {
    const matcher = new RegExp(reveal, "i");
    for (const button of [...document.querySelectorAll("button, [role=button], [role=tab]")])
      if (matcher.test((button.innerText || "").trim())) button.click();
    await settle();
  }
  const textOf = (element) => (element.innerText || "").replace(/\\s+/g, " ").trim();
  return [...document.querySelectorAll("a[href]")].map((anchor) => {
    const text = textOf(anchor);
    let card = anchor.parentElement;
    while (card && card !== document.body && textOf(card).length <= text.length + 12) card = card.parentElement;
    let section = card;
    while (section && section !== document.body && !/^\\D{0,40}(19|20)\\d\\d\\b/.test(textOf(section))) section = section.parentElement;
    return { href: anchor.href, text, context: card ? textOf(card).slice(0, 300) : "", section: section ? textOf(section).slice(0, 60) : "" };
  });
})()`;

/** Opens a page in a hidden, sandboxed window with its own session and reads its links after its scripts have run. */
export const renderPageLinks: RenderPageLinks = async (url, revealClick) => {
  const window = new BrowserWindow({
    show: false, width: 1280, height: 900,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition, images: false },
  });
  // The page must not open windows or navigate away from the site being read.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, target) => { if (new URL(target).host !== new URL(url).host) event.preventDefault(); });
  // A download link the reveal step might hit is never saved by this window.
  const session = window.webContents.session;
  const blockDownload = (event: Electron.Event) => event.preventDefault();
  session.on("will-download", blockDownload);
  const timer = setTimeout(() => window.destroy(), loadTimeoutMs * 2);
  try {
    await Promise.race([
      window.loadURL(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${url} took too long to load`)), loadTimeoutMs)),
    ]);
    return await window.webContents.executeJavaScript(collectScript(revealClick), true) as RenderedLink[];
  } finally {
    clearTimeout(timer);
    session.removeListener("will-download", blockDownload);
    if (!window.isDestroyed()) window.destroy();
  }
};
