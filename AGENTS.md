# GetGo Tools Engineering Instructions

## Question fixes require user review

- When fixing or generating a question opened in Tools, change the editable draft only. Do not overwrite saved question files unless the user explicitly requests saving or persisting the changes.
- Inspect the saved record and pending AI/editor drafts first. Update the current draft, preserve unrelated edits, and supersede stale conflicting proposals through the existing draft lifecycle so refresh cannot restore old code.
- Put Static changes into the Static inline-edit draft where applicable. Validate both drafts and leave Save/review confirmation to the user. If the draft workflow is inaccessible, report the blocker instead of writing directly to saved JSON.

This desktop repository follows the same engineering principles as `tnp-getgo-web`, adapted for Electron and local quiz repositories.

- All AI rules for quiz content (import, solve, explain, translate, normalize, Dynamic) live in one skill, `.codex/skills/getgo-ai`: `SKILL.md` is the shared core and `references/` holds one module per task. Tools puts the core and the task's module into every AI request (`src/features/ai/main/ai-skill.ts`), for every provider. Change rules there, never as new prose in a prompt string, and keep prompt strings to the task's own contract.
- Maintain Tools-owned Codex skills only under `.codex/skills`. Never create or update them in a user-private or machine-global skill directory. Do not duplicate a cross-project skill; establish an explicit repository-owned shared source when both Tools and Web genuinely own it.
- For UI work, read and follow `.agents/ui-ux/AGENTS.md` and the task-specific files it links.
- For background jobs (anything on the Jobs page), read and follow `.agents/jobs/AGENTS.md`: the job lifecycle, one task per item, and the job toast.
- Keep modal copy short: follow "Modal copy" in `.agents/ui-ux/modals.md` (at most one short description sentence, no restated fields or internal job details).
- Read an existing shared component's implementation and TypeScript contract before using or extending it. Do not guess its behavior from its name.
- Prefer shared schema-driven fields, modal primitives, tables, state components, and animation utilities over raw or page-specific controls.
- Feature code must use the shared components in `src/shared/ui` for interactive controls and established UI patterns. Do not add raw buttons, ad-hoc icon buttons, tabs, form controls, dialogs, tables, loading indicators, or page-specific substitutes when a shared primitive exists; extend or add a shared `ui` primitive first when one is missing.
- All feature forms must be schema-driven through the shared `Form`/`FormSchema` system, including dynamic or repeatable sections via shared custom fields such as `EditTable`. Do not hand-compose labeled inputs or maintain a parallel page-specific form system.
- Icon buttons must use the shared `Button` component with `variant="icon"`. Keep them simple, borderless, and free of rotate, scale, spring, or novelty hover animations; only use restrained color/background state changes.
- Keep renderer UI, reusable domain logic, repository persistence, Electron IPC, and preload APIs separate.
- Renderer components must never access Node.js, the filesystem, or Electron directly. Use the typed preload API; keep validation and filesystem rules in feature domain/repository modules.
- Localize every user-facing string and accessible name in English and Vietnamese. New shared locale infrastructure belongs under `src/shared/localization`.
- Preserve accessibility, keyboard behavior, responsive layouts, loading states, reduced motion, and light/dark themes.
- Reuse GetGo Web's visual language and interaction contracts so equivalent controls behave consistently across both applications.
- Any renderer action that requires an authenticated Firebase session must run through `useAuth().requireAuth(action)` before invoking preload, IPC, or network operations. When signed out, open the shared sign-in flow and resume the pending action after successful authentication; never expose a backend "sign in required" failure as the normal authentication UX, and never create a page-specific sign-in dialog.
- Keep security boundaries intact: context isolation on, Node integration off, sandbox on, validated IPC inputs, and allowlisted external URLs.
- Run `npm run typecheck`, targeted tests, and `git diff --check` before reporting a change complete. Run the production build when build configuration or packaging is affected, or when the user requests it.
- Automatically rebuild and restart GetGo Tools whenever Electron main/preload, IPC, startup/configuration, dependencies, or vendored Logics change. For Logics changes, build the current `tnp-getgo-logics`, refresh and verify the vendored package plus generated editor types, restart Tools, and confirm the new runtime is ready before handoff; do not leave these steps to the user. For playbook/prompt-only Logics edits use the two-command fast path in the workspace `AGENTS.md` (`node --test --import tsx tests/authoring.test.ts` then `npm run build:fast` in `tnp-getgo-logics`) and run nothing else.
- Start the renderer through the package scripts, which force Vite dependency optimization. Do not replace them with a raw `vite` invocation after a same-version local Logics refresh.
- Remove unused imports, locals, and parameters in every changed file. TypeScript's `noUnusedLocals` and `noUnusedParameters` checks are mandatory and must not be disabled or bypassed to complete a refactor.
- Preserve unrelated user changes in a dirty worktree.
- For Git checkpoint requests, follow `.codex/skills/getgo-commit/SKILL.md`: this user's "commit" requests include pushing every involved repository to its configured upstream unless explicitly local-only.

## Professional conduct and change discipline

- **Never play dumb.** Do not ignore information the user already provided, ask them to repeat established context, pretend not to understand a clear request, deny repository behavior without inspecting it, or knowingly choose a more complicated interpretation than the straightforward one.
- Work ethically, professionally, and in the user's interest. Never misrepresent progress, invent requirements, deliberately prolong work, or introduce unnecessary complexity that wastes the user's time or resources.
- Read and trace the existing implementation before changing it. State what the current flow already does, identify the smallest missing behavior, and preserve everything outside that behavior.
- Implement the narrowest change that satisfies the request. Do not redesign architecture, replace working APIs, alter lifecycle semantics, or broaden routing/state behavior when a localized change is sufficient.
- Do not pretend an existing capability is absent. Verify it in code first, then build on it. When the user describes existing behavior, treat that as an explicit constraint and confirm it against the repository before editing.
- Before editing, identify the exact call path and regression risks. After editing, inspect the final diff to ensure only intended files and behaviors changed, then run proportionate validation.
- If a change causes a regression, stop extending it. Revert the incorrect part immediately, restore the last working behavior, and apply a smaller correction.
- Be transparent about mistakes and uncertainty. Do not use speculative explanations as justification for additional work; verify the cause with repository evidence.
- Optimize for correct outcomes and minimal user effort, not the amount of code written or time spent.

## Architecture boundaries

- `src/app`: renderer and Electron composition roots; no feature implementation.
- `src/features`: feature-owned domain, repository, main-process, page, and component modules.
- `src/shared`: cross-feature domain contracts, UI primitives, shell components, and localization.
- `src/renderer`: thin renderer entrypoint plus static renderer assets.
- `src/main`: thin Electron entrypoint facade.
- `src/preload`: the minimal typed bridge exposed to the renderer.
- Tests should exercise core and repository behavior without requiring the UI.

Do not put persistence rules in React components or duplicate domain validation in IPC handlers. Client validation improves UX; core/repository validation remains authoritative.

## Source-file size and feature structure

- Target 150–300 lines for ordinary source files. Treat 400 lines as a refactoring warning and 600 lines as a hard limit for hand-written application code.
- Before adding behavior to a file over 400 lines, first extract the cohesive responsibility being changed. Do not make a large file larger unless the change is a small corrective edit needed to enable that extraction.
- Keep React page/controller files focused on routing, loading, and composition. Extract forms, tables, panels, dialogs, hooks, status renderers, and action menus into feature-named files.
- Keep the Electron bootstrap focused on application lifecycle and handler registration. Put each IPC domain and its orchestration in its owning feature's `main` directory.
- Keep functions below 50 lines when practical; review functions over 80 lines for extraction.
- Do not split code merely to satisfy a line count. Avoid pass-through wrappers, generic dumping grounds, and fragments that must always be read or changed together.
- Generated files, fixtures, schemas, locale catalogs, and intentionally tabular data may exceed 600 lines when splitting would reduce clarity.
- Use `npm run check:source-size` to report oversized files. Existing oversized files are migration debt; new files and files made larger must respect the limits.
