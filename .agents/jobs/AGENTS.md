# Background job instructions

Read this before adding or changing a background job (anything listed on the Jobs page).

## Lifecycle

- A job moves `queued → running (↔ paused) → completed | failed | cancelled`. Set the terminal status, `finishedAt`, `cancellable: false` and `pausable: false` in a `finally` path, so no exit (success, error, cancel) leaves the job `running`.
- On load, a job stored as `queued`, `running` or `paused` was interrupted by a restart: resume it, or mark it `failed` and `retryable` with a message that says so. Never show it as still running.
- Register the manager in `src/features/jobs/main/background-jobs-ipc.ts` (list, cancel, pause, resume, retry, delete, clear finished). The Jobs page only knows what that snapshot returns.

## Tasks (subtasks)

- A job that works through a list of items (files, quizzes, questions, sites, deploy phases) shows **one task per item** in `job.report.steps`. Build them with `src/features/jobs/main/job-task-tracker.ts`: `createJobTask` for every item up front, `startJobTask` when an item starts, `finishJobTask` with `completed`, `failed` (with the error as detail), or `skipped` (with the reason) when it ends. Persist after each change.
- `job.completed` / `job.total` count those items and drive the progress bar only. They never decide a task's status.
- Only a job that is truly a single step may leave `report` unset. The Jobs page then shows one task that mirrors the job's status (`normalizeBackgroundJobReport`).
- `normalizeJobTaskReport` closes any task still `running` or `pending` when the job has finished, so an interrupted job never shows a task as still running. Do not rely on it for the normal path: finish every task yourself.

## Starting a job

- A start call returns the job (or its id). The renderer's success toast passes it as `job` to `toast.show`, so clicking the toast opens the job (see "Jobs" in `.agents/ui-ux/AGENTS.md`).
- Starting the same scope again while a job for it is active returns that job instead of queueing a duplicate.

## Tests

- Test the manager's lifecycle (completes, fails, cancels, is interrupted) and that each item gets its own task with the right final status.

## Retry

- A job's Retry and a task's Retry go through `jobs:retry` / `jobs:retry-task`. A manager may restart the same job or create a new one; both are fine.
- When a retry creates a new job, the job page opens that new job (`retriedJob` in `src/features/jobs/domain/retried-job.ts` finds it: same kind, not there before the retry). Do not make the person look for it on the Jobs list. Keep this in the shared job page; do not add per-kind navigation.

## Results of a task

- A task that made or used something the person may want to look at names it: `resultRoute` for a page in Tools (a quiz, a question), `resultFile` for a file in the quiz repository (repo-relative, e.g. `sources/ikmc/2023/cadet-pakistan.pdf`).
- The shared job page shows an icon button for each: Open file (FileSearch) and View result (ArrowUpRight). Do not add per-kind buttons; set the fields when the task finishes.
- Set them wherever it is meaningful: a downloaded file, a copy of a stored file (the stored one), an imported quiz, a fixed question. Leave them out when there is nothing to show.
- `jobs:open-task-file` only opens a task's own `resultFile`, and only inside the quiz repository.

## View result (every job)

- Every job has a View result: the page of what it produced or touched (the quiz, its folder or topic, the source PDFs, the environment, …), whatever its status. The jobs snapshot fills it with `jobResultRoute` (`src/features/jobs/domain/job-result-route.ts`): the job's own `route`, else the shared page of its tasks' `resultRoute`, else its kind's default page. A route to the Jobs pages does not count.
- A new job kind must get a case in `defaultResultRoute` (the `never` check fails typecheck otherwise), and should set `route` or task `resultRoute` to the exact thing it made. `tests/job-result-route.test.ts` checks every kind.

## Where jobs start

- The Jobs page only lists, opens, cancels, retries and clears jobs. It never starts one: no "Sync …" or "Import …" buttons there.
- A job starts from the manager page that owns its data (Source sites: Scan, Download, Convert; Source PDFs: Import to V3; a quiz: its AI actions), and that page's toast links to the job (`toast.show({ job })`).

## Refused results

- When a check refuses a usable AI result, keep the result and its reasons on the job (`rejected`, or throw `RejectedProposalError`), so the question page can offer Apply anyway. A quiz-wide job hands it to the question with `handOffRejected`.
- Never apply it automatically. With no usable result, or one that names missing images, say so and offer Retry only.

## Restarts

- A job that can safely run again (it skips work already done, like downloads) starts again by itself after Tools restarts, as a new job (`resumeInterrupted` in `source-pdf-sync-jobs.ts`). A paused job waits for Retry.

