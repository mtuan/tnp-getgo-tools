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
- Pages load fast: render the layout at once, read only the current level, keep slow checks (hashing, git, folder scans) off the first render and never poll them; loading states use `ui.Skeleton` in the ready layout, never a full-page spinner. Details in `loading-states.md`.
- Respect `prefers-reduced-motion` and avoid transformed ancestors around fixed or portaled overlays.

## Buttons

- A button that is loading or processing is always disabled: it cannot be clicked again and it looks disabled (dimmed), with the spinner in place of its icon. The shared `ui.Button` does this for any `loading` button, so pages only pass `loading`; never style a busy button as active.

## Long operations run as jobs

- Anything that can take more than a moment (git pull/push/fetch/switch, AI calls, builds, deploys, imports) runs as a background job on the Jobs page (see `.agents/jobs/AGENTS.md`), with one task per step. The page starts the job, shows a job toast, and then only reports the job's status (progress in the row, the last failure inline). Never await a long operation inside a dialog or button handler.
- A background check the page starts on its own (for example checking origin on open, or a refresh) is quiet: keep the current values in place, show no progress bar or skeleton, and show only a small spinner (`mini-spinner v2-title-spinner`) right after the row's title. Progress bars are for steps the person starts.
- A page may still read fast local state directly (for example `git status`), and show saved results (for example a saved AI summary) without a job.

## Status colors and confirmations

- Every status that needs attention (changes not deployed, build needed, behind origin, newer branch, not deployed) uses the warning color (`v2-inline-warning` in V2 rows); errors use the danger color; a good state may use success. Never show a warning state in plain text.
- Every deploy asks first through `ui.ConfirmPopover`. A Dev deploy uses the primary color; a Production deploy uses the danger color and says it changes the live environment.

## Page headers and breadcrumbs

- Every page renders one shared `ui.PageHeader`. Its `title` is the page itself: the entity's name on a detail page, the current folder on a folder page.
- One rule for every v2 page, following the sidebar and then the route: `GetGo Tools › <sidebar section> › <sidebar page> › <folder> › … › <item> › <sub-item>`. Below the sidebar page there is one crumb per route level, and each links to that level. Examples: `GetGo Tools › Content › Quizzes › IKMC › Benjamin › <quiz> › Question 3 › Static`, `GetGo Tools › Firebase › Dev › IKMC › Benjamin › <quiz preview>`, `GetGo Tools › Firebase › Dev › Sale events`, `GetGo Tools › Content › Source sites › kangaroo-pakistan`, `GetGo Tools › System › Jobs › <job>`. Pages kept off the sidebar (Source PDFs, Access, V2 topics) sit in the section they belong to the same way.
- The whole trail is built from the route by `v2RouteTrail` (`src/shared/domain/v2-route-breadcrumbs.ts`), the single route-to-crumb map, and the shell's route header renders it. Pages never build crumbs: on v2 routes `PageHeader`'s `breadcrumbs` is ignored (it is for v1 pages only). A page only names levels: its `title` names the last crumb, and `crumbLabels` (route → label, any route form; see `crumbKey`) names the folders, topics and quizzes above it that it has loaded. Content pages get theirs from `contentCrumbLabels` / `v3FolderCrumbLabels`. Labels a page gave are remembered for the session, so a level keeps its name on the pages below it.
- Sidebar sections and sidebar pages always show their sidebar label (`Firebase › Dev`), never the page's title. The section crumb is plain text (sections have no page). Every other crumb but the last is a link, rendered in the accent color (hover: darker shade and underline); never style a clickable crumb like plain text. A `?tab=` stays on the crumbs below a tabbed page (Dev folders link to `?tab=quizzes`).
- When adding a route or nesting a page, extend `v2RouteTrail` and `tests/v2-route-breadcrumbs.test.ts`; a level that is only state (not in the route) cannot have a crumb, so put it in the route first (as `&quiz=` is).
- The top bar has one route header. It shows the route's trail the moment you navigate; a crumb whose name must load first (a quiz, a job) is a skeleton until the page hands over its header.
- The header's small label (eyebrow) is always the route's sidebar section on v2 routes; a page's own `eyebrow` is ignored there.
- Tabs always go in the page body, right below the header, never in the route/breadcrumb header (no `ui.Tabs` in `PageHeader`'s `navigation` or `actions`). The selected tab is the `?tab=` query param (e.g. `/v2/environments/development?tab=quizzes`), never a path segment.
- A page's actions (deploy, verify, sign in, add) go in its `PageHeader` `actions`, in the route header.
- Page status (not signed in, never checked, items needing attention) is a `ui.Banner` (info / warning / error / success) below the tabs, never plain status text. Put the fix inside the banner only when it is a one-time action (Sign in, Remove); repeatable actions (Verify, Deploy) stay in the header. Show no banner when all is well.
- When a blocker makes a page's actions impossible (not signed in, missing setup), hide those actions, in the header and in rows, and show the blocker's status in their place, with its fix in a banner. Actions come back once it is resolved; never show buttons that can only fail.
- Never wrap a page's only content in a single `ui.Panel`: put the table or list directly in the page. Use panels only to separate several sections.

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
