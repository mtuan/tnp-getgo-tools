import { BrowserWindow, net, session as electronSession } from "electron";
import type { RenderedLink } from "../domain/source-sites.js";
import { rawHeaders, type DownloadResponse } from "./download-response.js";

export type RenderPageLinks = (url: string, revealClick?: string) => Promise<RenderedLink[]>;
/** Fetches a file; throws "<url>: HTTP <status>" when the site answers with an error. */
export type DownloadFetch = (url: string) => Promise<DownloadResponse>;

/** The session of the hidden scan windows. Tools' own: nothing is copied from the person's browser. */
const partition = "source-site-scan";
/** Longest wait for the answer, and then for each next piece of the file. */
const downloadTimeoutMs = 120_000;

/**
 * Downloads through Tools' own hidden browser session, the one that reads "browser" pages, with that session's
 * own user agent and the cookies the site gave it while it was read (and keeps any it sets). Headers are left as
 * Chromium sends them; redirects are followed by Chromium.
 *
 * Uses `net.request` rather than the session's `fetch`: Electron's fetch copies the response headers into a
 * `Headers` object inside an event handler, so a header with non-Latin-1 text (a Vietnamese Google Drive file
 * name) threw an uncaught exception instead of failing the download. Here headers stay plain strings, and every
 * problem rejects this one download (or errors its body), which the job logs before moving on.
 */
export const sessionFetch: DownloadFetch = (url) => new Promise<DownloadResponse>((resolve, reject) => {
  const fail = (cause: unknown) => new Error(`${url}: ${cause instanceof Error ? cause.message : String(cause)}`);
  let settled = false;
  let request: Electron.ClientRequest;
  try {
    request = net.request({ url, session: electronSession.fromPartition(partition), useSessionCookies: true, redirect: "follow" });
  } catch (cause) { reject(fail(cause)); return; }
  let timer = setTimeout(() => {
    if (!settled) { settled = true; reject(fail("timed out")); }
    try { request.abort(); } catch { /* already finished */ }
  }, downloadTimeoutMs);
  request.on("error", cause => {
    clearTimeout(timer);
    if (!settled) { settled = true; reject(fail(cause)); }
  });
  request.on("response", response => {
    try {
      const status = response.statusCode;
      if (status < 200 || status > 299) {
        clearTimeout(timer);
        settled = true;
        reject(fail(`HTTP ${status}`));
        response.on("data", () => {}); // let Chromium drain and close the answer
        response.on("error", () => {});
        return;
      }
      const headers = rawHeaders(response.headers);
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      let open = true;
      const stop = (cause?: unknown) => {
        if (!open) return;
        open = false;
        clearTimeout(timer);
        if (cause === undefined) controller.close(); else controller.error(fail(cause));
      };
      const idle = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { stop("timed out while receiving the file"); try { request.abort(); } catch { /* finished */ } }, downloadTimeoutMs);
      };
      const body = new ReadableStream<Uint8Array>({
        start: c => { controller = c; },
        cancel: () => { open = false; clearTimeout(timer); try { request.abort(); } catch { /* finished */ } },
      });
      response.on("data", chunk => { if (open) { idle(); controller.enqueue(new Uint8Array(chunk)); } });
      response.on("end", () => stop());
      response.on("aborted", () => stop("the site closed the connection"));
      response.on("error", cause => stop(cause));
      request.on("error", cause => stop(cause));
      idle();
      settled = true;
      resolve({
        status, ok: true, headers, body,
        arrayBuffer: async () => {
          const chunks: Uint8Array[] = [];
          const reader = body.getReader();
          for (let next = await reader.read(); !next.done; next = await reader.read()) chunks.push(next.value);
          return Uint8Array.from(Buffer.concat(chunks)).buffer;
        },
      });
    } catch (cause) {
      clearTimeout(timer);
      if (!settled) { settled = true; reject(fail(cause)); }
      try { request.abort(); } catch { /* finished */ }
    }
  });
  request.end();
});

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
