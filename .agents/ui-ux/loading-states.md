# Loading and Content-State Guidelines

- Load all required data for a coherent page or active view before rendering it as complete.
- Do not reveal raw IDs or partially resolved metadata that later shifts.
- Use geometry-matching skeletons for structured initial loads, not generic centered spinners.
- When a whole page or route is loading and no skeleton fits, render the shared `ui.PageLoading` (with a localized `label`) either as the page itself or as a direct child of the page's root element, next to at most its `PageHeader`. The shared CSS then centers it in the content area on every page. Never build a page-local spinner, and never wrap `PageLoading` in an extra container or give it page-specific sizing. Use `mini-spinner` only for inline or section-level progress.
- Keep skeleton geometry consistent with the final labels, controls, tables, gaps, and responsive arrangement.
- Animate each top-level loading, loaded, empty, or error state once using shared animation utilities.
- Do not stack equivalent animations on parent and child containers.
- Preserve layout, scroll position, fixed controls, focus, and interaction during transitions.
- Provide localized actionable error states and localized empty states with a relevant next action.
- Verify loading, loaded, empty, and error states independently in both themes.
# Failure isolation

- Treat required page data separately from optional media and secondary metadata.
- One missing icon, image, resource, or malformed optional record must not replace the whole page with an error state.
- Resolve independent rows/cards with settled results, preserve successful items, and show/log a localized item-level fallback for failures.
- Use the shared image component so loading and broken-asset states stay inside the image boundary.

## Job task progress

Job task progress: a running task with measurable progress sets `completed` and `total` on its step, so its progress bar is determinate. Any percentage shown in the task label must come from the same `completed / total`; without them the bar is indeterminate and must not look like a percentage.
