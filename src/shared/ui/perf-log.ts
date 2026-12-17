/**
 * Temporary first-dialog lag diagnostics. In dev, every entry is POSTed to the Vite dev server, which appends it
 * to tmp/ui-perf.log (see the ui-perf-log plugin in vite.config.ts). Remove once the cause is found.
 */
const enabled = import.meta.env.DEV;
const t = () => Math.round(performance.now());
let lastClick: { at: number; target: string } | null = null;

export function perfLog(event: string, data: Record<string, unknown> = {}) {
  if (!enabled) return;
  const line = JSON.stringify({ t: t(), event, ...data });
  // console.log, not debug: DevTools hides debug messages unless "Verbose" is enabled.
  console.log("[ui-perf]", event, data);
  void fetch("/__ui-perf-log", { method: "POST", body: line, keepalive: true }).catch(() => undefined);
}

function describe(target: EventTarget | null) {
  if (!(target instanceof Element)) return String(target);
  const button = target.closest("button, a, [role='button']") ?? target;
  return `${button.tagName.toLowerCase()}${button.className ? `.${String(button.className).trim().split(/\s+/).join(".")}` : ""}`
    + `${button.getAttribute("aria-label") ? `[${button.getAttribute("aria-label")}]` : ""}`;
}

/** Logs every animation frame for `duration` ms, flagging frames longer than 20 ms. */
export function traceFrames(label: string, duration = 500) {
  if (!enabled) return;
  const start = performance.now();
  let previous = start;
  const frames: number[] = [];
  const step = (now: number) => {
    frames.push(Math.round(now - previous));
    if (now - previous > 20) perfLog("long-frame", { label, sinceStart: Math.round(now - start), frameMs: Math.round(now - previous) });
    previous = now;
    if (now - start < duration) window.requestAnimationFrame(step);
    else perfLog("frames", { label, count: frames.length, frames, maxMs: Math.max(...frames) });
  };
  window.requestAnimationFrame(step);
}

export function perfDialogCommitted(title: string) {
  if (!enabled) return;
  perfLog("dialog-commit", { title, sinceClick: lastClick ? t() - lastClick.at : null, click: lastClick?.target });
  traceFrames(`dialog:${title}`);
}

if (enabled && typeof window !== "undefined") {
  perfLog("boot", { url: location.href, fontsStatus: document.fonts?.status });
  window.addEventListener("pointerdown", event => {
    lastClick = { at: t(), target: describe(event.target) };
    perfLog("click", { target: lastClick.target });
  }, true);
  document.fonts?.addEventListener("loading", event => perfLog("font-loading", {
    fonts: (event as FontFaceSetLoadEvent).fontfaces.map(font => `${font.family} ${font.weight} ${font.style}`) }));
  document.fonts?.addEventListener("loadingdone", event => perfLog("font-loaded", {
    fonts: (event as FontFaceSetLoadEvent).fontfaces.map(font => `${font.family} ${font.weight} ${font.style}`) }));
  const observe = (type: string, map: (entry: PerformanceEntry) => Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    try {
      new PerformanceObserver(list => list.getEntries().forEach(entry => perfLog(type, map(entry))))
        .observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
    } catch (cause) {
      perfLog("observer-unsupported", { type, error: String(cause) });
    }
  };
  observe("longtask", entry => ({ start: Math.round(entry.startTime), duration: Math.round(entry.duration) }));
  observe("long-animation-frame", entry => {
    const frame = entry as PerformanceEntry & {
      blockingDuration?: number; renderStart?: number; styleAndLayoutStart?: number;
      scripts?: Array<{ invoker?: string; sourceURL?: string; sourceFunctionName?: string; duration: number }>;
    };
    return {
      start: Math.round(frame.startTime), duration: Math.round(frame.duration),
      blocking: Math.round(frame.blockingDuration ?? 0),
      // Time spent in rendering (style, layout, paint) after scripts.
      renderMs: frame.renderStart ? Math.round(frame.startTime + frame.duration - frame.renderStart) : undefined,
      styleLayoutMs: frame.styleAndLayoutStart ? Math.round(frame.startTime + frame.duration - frame.styleAndLayoutStart) : undefined,
      scripts: frame.scripts?.filter(script => script.duration > 5).map(script =>
        `${Math.round(script.duration)}ms ${script.invoker ?? ""} ${script.sourceFunctionName ?? ""} ${script.sourceURL?.split("/").pop() ?? ""}`),
    };
  });
  observe("event", entry => ({ name: entry.name, start: Math.round(entry.startTime), duration: Math.round(entry.duration),
    processing: Math.round((entry as PerformanceEventTiming).processingEnd - (entry as PerformanceEventTiming).processingStart) }),
  { durationThreshold: 50 });
}

/**
 * Dev-only page load timing. Logs `route-load` with the time from a route change until the page shows no
 * `ui.Skeleton` and no `ui.PageLoading` for two frames in a row (`readyMs`), and until the first frame with no
 * `ui.PageLoading` (`layoutMs`: the page's layout is showing), so page loads can be compared
 * before and after a change. Gives up after 20 s (`timedOut`).
 */
let routeLoadToken = 0;
export function perfRouteLoad(route: string) {
  if (!enabled) return;
  const token = ++routeLoadToken;
  const start = performance.now();
  let quietFrames = 0;
  let layoutMs: number | null = null;
  const step = () => {
    if (token !== routeLoadToken) return;
    const elapsed = performance.now() - start;
    const busy = document.querySelector(".ui-skeleton, .ui-page-loading");
    if (layoutMs === null && !document.querySelector(".ui-page-loading")) layoutMs = Math.round(elapsed);
    quietFrames = busy ? 0 : quietFrames + 1;
    if (quietFrames >= 2 && elapsed > 50) return perfLog("route-load", { route, layoutMs, readyMs: Math.round(elapsed) });
    if (elapsed > 20_000) return perfLog("route-load", { route, layoutMs, readyMs: Math.round(elapsed), timedOut: true,
      waitingOn: busy ? describe(busy.closest("[class]") ?? busy) : null });
    window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
}
