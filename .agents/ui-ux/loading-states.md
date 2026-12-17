# Loading and Content-State Guidelines

## Fast loading

- A page renders its layout at once. Never hold the whole page on its slowest read: show the parts that are ready and put skeletons where the rest will go.
- Read only what the current page, tab or folder level shows. Never scan a whole tree (all topics, all quizzes, all questions) to draw one level; load deeper levels when the user opens them.
- Slow checks (hashing files, git commands, folder scans, network calls) run after the first render, in the background or as a Tools job. Never put them on the first-render path.
- Never repeat a slow check on a short interval (polling every few seconds). Refresh on a real trigger instead: the page opening, the window regaining focus, a job finishing, a file watcher event or the user pressing Refresh. Cheap reads may still poll.
- Keep the results of slow checks in main-process caches keyed by what they depend on (path and mtime, git HEAD), so revisiting a page is instant.
- When changing a page's loading, measure it before and after. In dev every route change logs `route-load` (`layoutMs`: layout showing, no `ui.PageLoading`; `readyMs`: no skeletons left) to the console and `tmp/ui-perf.log` (`perfRouteLoad` in `src/shared/ui/perf-log.ts`). To script it, start Tools with `GETGO_TOOLS_CDP_PORT=9333`, connect with playwright-core `connectOverCDP`, and navigate with `window.__getgoNavigate(route)`.

## Skeletons and stable layout

- The loading state keeps exactly the ready layout: the same header, tabs, rows, titles, labels and action slots, with skeletons only where the loaded values and buttons will go. Nothing moves when the data arrives.
- Build skeletons with the shared `ui.Skeleton`: `shape="text"` for a line of text, `shape="control"` for a button or select (the shared control height), `shape="icon"` for an icon button. Never style a page-local placeholder.
- A skeleton that stands in for text has that text's line height (`height: 1lh` in the text's own font size) and a typical width.
- V2 action rows use `V2ActionRow loading`: the description and fact values become text skeletons, and the caller passes control skeletons in its action slots. Tables keep their columns and show skeleton rows.
- No full-page spinner. Use the shared `ui.PageLoading` (with a localized `label`) only when the page's layout itself cannot be known yet; render it as the page or as a direct child of the page's root next to at most its `PageHeader`, never wrapped or page-sized. Use `mini-spinner` only for inline or section-level progress.
- Long operations run as Tools jobs; the page only shows their status (see `AGENTS.md`, "Long operations run as jobs").

## Content states

- Do not reveal raw IDs or partially resolved metadata that later shifts; show a skeleton until the name is known.
- Animate each top-level loading, loaded, empty, or error state once using shared animation utilities.
- Do not stack equivalent animations on parent and child containers.
- Preserve layout, scroll position, fixed controls, focus, and interaction during transitions.
- Provide localized actionable error states and localized empty states with a relevant next action.
- Verify loading, loaded, empty, and error states independently in both themes.

## Failure isolation

- Treat required page data separately from optional media and secondary metadata.
- One missing icon, image, resource, or malformed optional record must not replace the whole page with an error state.
- Resolve independent rows/cards with settled results, preserve successful items, and show/log a localized item-level fallback for failures.
- Use the shared image component so loading and broken-asset states stay inside the image boundary.

## Job task progress

- A running task with measurable progress sets `completed` and `total` on its step, so its progress bar is determinate. Any percentage shown in the task label must come from the same `completed / total`; without them the bar is indeterminate and must not look like a percentage.
