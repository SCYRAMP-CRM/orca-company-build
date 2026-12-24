# Coordinator loop

Use `get_current_run` or `create_run` on the coordinator's host. Keep its ID. Use `create_dispatch_task` with `spec`, `run` and `deps` for explicit Task dependencies. Keep concurrent
editors in separate workspaces when they could modify the same files. On a wake, use `list_dispatch_tasks` with `status: "ready"` and use `start_worker` with the task ID,
worktree and agent. A succeeded investigation can report a failing check.
When a later task needs a passing result, inspect the evidence before
starting it.

Changing saved dependencies or switching the bound Run requires the corresponding authorized action. Workers with inline specs do not
replace a requested dependency graph. With several Runs, keep the owning
Run ID attached to each Task and use explicit Run targeting. Orca can wake
you for an older Run while an implicit operation targets the latest one.
