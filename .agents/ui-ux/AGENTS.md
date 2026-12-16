# UI/UX Engineering Instructions

Read these instructions when changing pages, components, layouts, styling, responsive behavior, animations, accessibility, localization, or user-facing interactions.

## UI system

- Use an existing shared renderer component whenever it matches the interaction.
- Read its complete source and exported types before use or extension.
- Verify supported props, composition, defaults, keyboard behavior, loading behavior, accessibility, and variants instead of guessing.
- Extend a shared primitive when behavior applies to multiple entry points.
- Keep equivalent controls visually and behaviorally consistent with GetGo Web.
- Never substitute native controls when the shared UI system defines a corresponding styled interaction.
- Feature components must source interactive controls and established patterns from `src/renderer/ui`. If a needed primitive is missing, create or extend it there before using it in a page; do not introduce page-local control implementations.
- Every feature form must use the shared schema-driven `Form`/`FormSchema` API. Model repeatable and conditional fields declaratively, using shared custom fields such as `EditTable` where needed; never assemble a page-specific form from manually labeled controls.
- All icon-only actions use the shared `Button` with `variant="icon"`. They are borderless and must not rotate, scale, spring, or use novelty motion on hover or press.

## Themes and color

- Every new UI must support light and dark themes.
- Use shared theme variables and semantic colors rather than isolated feature colors.
- Verify contrast for text, icons, borders, focus indicators, disabled states, overlays, and menus in both themes.

## Interaction states

- Define intentional default, hover, pressed, focus, disabled, loading, empty, error, and success states where applicable.
- Catch failures where the UI can show localized, actionable feedback.
- Gate every authenticated action with the shared `useAuth().requireAuth(action)` flow. A signed-out action must open the standard sign-in dialog and automatically continue after successful sign-in; a raw backend authentication error is not an acceptable sign-in experience. Do not duplicate authentication checks or build feature-specific sign-in UI.
- Keep layout stable while content loads or changes state.
- Respect `prefers-reduced-motion` and avoid transformed ancestors around fixed or portaled overlays.

## Buttons

- A button that is loading or processing is always disabled: it cannot be clicked again and it looks disabled (dimmed), with the spinner in place of its icon. The shared `ui.Button` does this for any `loading` button, so pages only pass `loading`; never style a busy button as active.

## Page headers and breadcrumbs

- Every page renders one shared `ui.PageHeader`. Its `title` is the page itself: the entity's name on a detail page, the current folder on a folder page.
- One rule for every v2 page, following the sidebar: `GetGo Tools › <sidebar section> › <sidebar page> › <sub-pages> › <title>`. Examples: `GetGo Tools › Content › Quizzes`, `GetGo Tools › Content › Source sites › kangaroo-pakistan`, `GetGo Tools › Development › Web`, `GetGo Tools › System › Jobs › <job>`. Pages kept off the sidebar (Source PDFs, Access, V2 topics) sit in the section they belong to the same way.
- The trail is built from the route by `v2RouteAncestors` (`src/app/renderer/v2-route-breadcrumbs.ts`), the single route-to-crumb map. The section crumb is plain text (sections have no page). The sidebar page is a link once you are below it, and the current page (last crumb) is plain text. Parent crumbs with a page always render as links in the accent color (hover: darker shade and underline); never style a clickable crumb like plain text.
- The top bar has one route header. It shows the route's trail the moment you navigate; a crumb whose name must load first (a quiz name) is a skeleton until the page hands over its own header with the real title and actions.
- The header's small label (eyebrow) is always the route's sidebar section on v2 routes; a page's own `eyebrow` is ignored there.
- Tabs always go in the page body, right below the header, never in the route/breadcrumb header (no `ui.Tabs` in `PageHeader`'s `navigation` or `actions`). The selected tab is the `?tab=` query param (e.g. `/v2/environments/development?tab=quizzes`), never a path segment.
- A page's actions (deploy, verify, sign in, add) go in its `PageHeader` `actions`, in the route header.
- Page status (not signed in, never checked, items needing attention) is a `ui.Banner` (info / warning / error / success) below the tabs, never plain status text. Put the fix inside the banner only when it is a one-time action (Sign in, Remove); repeatable actions (Verify, Deploy) stay in the header. Show no banner when all is well.
- When a blocker makes a page's actions impossible (not signed in, missing setup), hide those actions, in the header and in rows, and show the blocker's status in their place, with its fix in a banner. Actions come back once it is resolved; never show buttons that can only fail.
- Never wrap a page's only content in a single `ui.Panel`: put the table or list directly in the page. Use panels only to separate several sections.
- Pages must not pass their own ancestors in `breadcrumbs`. When adding a route or nesting a page, extend `v2RouteAncestors` and its test instead. Only the Quizzes (V3) and V2 topic pages add crumbs below their page, because those labels come from loaded content, and they follow the same shape.

## Navigation and Back

- The shell's Back button always returns to the previous route in Tools history. It falls back to the page's own back action, then to the parent route, only when there is no history.
- Navigate only through the shell's `goToRoute`/`onNavigate`/`onRouteChange`; never keep a private history or call `setCurrentRoute` to move between pages.
- A route change with no click or key press since the last one (a page adding or normalising its tab or query, an old route forwarding to a new one) is a redirect and replaces the current history entry (`isRouteRedirect` in `src/app/renderer/route-history.ts`). Links should still point at the canonical route (e.g. `?tab=static`, not a legacy tab name) so no redirect is needed.


- Text of unbounded length in a table cell (notes, reasons, messages, URLs, paths) uses `ui.CellText`: it wraps inside its column, stops at 2 lines with an ellipsis (`lines` for 1 or 3), and shows the full text on hover. Never let cell text spill into the next column or under a badge, and never use `white-space: nowrap` on inline text without a block-level ellipsis.

- Every job page has a "Back to source page" header action that opens the page that started the job. Do not wire this per job: `JobSourceRoutes` (`src/features/jobs/main/job-source-routes.ts`) records the open route for any job an IPC handler returns or creates, from the route the renderer reports on each navigation. A new job type only needs its start handler to return the job (or a jobs snapshot) through `ipcMain.handle`. The recorded route is the exact one (path, folder and query such as `?tab=`); never fall back to a guessed page. `job.route` stays the result link ("View result") and is shown only when it differs from the source.

## Required related guidance

- Forms or validation: read `forms.md` and `localization.md`.
- CRUD flows: read `crud.md`, `forms.md`, and `modals.md`.
- Modals, drawers, dropdowns, or overlays: read `modals.md` (including its "Modal copy" rules) and `accessibility.md`.
- Async/data-dependent UI: read `loading-states.md`.
- Responsive/orientation work: read `responsive.md`.
