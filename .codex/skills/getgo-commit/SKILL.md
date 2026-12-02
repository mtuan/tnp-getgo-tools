---
name: getgo-commit
description: Checkpoint and push current GetGo work across the involved repositories when the user requests commit or commit all. Honor an explicit local-only request.
---

# GetGo commit workflow

For this user's GetGo workspace, **commit includes push**. A request such as "commit", "COMMIT", or "commit all" authorizes committing the current work and pushing to the involved repositories' existing upstream branches. Stop at local commits only when the user explicitly requests local-only work. This preference does not authorize deployments, changing remotes, force-pushes, or rewriting published history.

1. Read the workspace and repository instructions. Inventory every repository involved in the task, including tracked, modified, staged, untracked and ignored task files. Include source, content, assets, provenance, generated declarations and dependency archives needed to reproduce the work. Preserve project boundaries and exclude credentials, caches and temporary diagnostics. Identify any necessary file that lives outside Git and report its recoverable location.
2. Inspect the changes and run applicable checks. Stage the complete checkpoint, including new files and intended deletions. Verify the staged tree rather than assuming a prior commit captured untracked content. Preserve newer user edits.
3. Inspect each current branch, configured upstream and remote. Fetch that upstream. Integrate remote changes without discarding either side; prefer a normal merge when both sides have commits so existing checkpoint history remains intact. Resolve ordinary conflicts and repeat the checks affected by integration. Do not reset, force-push, change targets or silently omit a repository to make a push succeed.
4. Commit and push each involved repository to its configured upstream. A successful local commit is an intermediate step. If authentication, branch protection, permissions or an unresolved semantic conflict blocks pushing, report the exact repository, completed local commit and blocker.
5. Verify that each remote branch contains the resulting commit, and inspect remaining worktree changes. Capture newer in-scope edits when needed to complete the checkpoint; distinguish later user work from files excluded from the original checkpoint. Report commit IDs and push results concisely, with precise exclusions or blockers.
