# Recovery and cleanup

Use `list_workers` with the owning Run, and `show_worker` and
`read_worker` for exact Dispatch evidence. Check returned liveness and
any recovery step. Lost and unverifiable attempts may still have live
agents. Never infer exit from silence or a timeout.

Retry the same Task after the cause changes. Use `start_worker` with its `task` and the latest failed Dispatch as `retryOf`. Placement must be selected again. A
settled paired-server attempt may retry on that server or locally, based
on the task's placement instructions. If retry linkage is unavailable,
report the gap. Creating a different task discards the retry chain.

Three consecutive failed starts in a retry chain trip
`circuit_broken`. A worker's own failed report does not advance that
count. Stop automatic retries and report the failure. Only the owning
Run's current coordinator can reopen the same Task if the user explicitly
asks to retry or reassign after the breaker. Reopening starts a fresh
series and retains prior failures in history. Inspect every retained
attempt before reuse or replacement. Resetting coordination state needs
the user's explicit approval to give up that state.

For explicit cancellation, `stop_worker` requests a guarded stop of the
exact owned attempt. Respect identity, custody and keep-open refusals.
With `stop_unknown`, inspect the receipt and `show_worker`; report
uncertainty if still unresolved. In an authorized user session, `abandon_worker` with the exact Dispatch fences the
assignment while leaving potentially live resources and is separate from
process cancellation. Let an in-flight stop resolve before abandonment.

Use `release_worker` for post-completion teardown. It may reclaim a terminal left by an eligible
failed start. Follow `release_pending` or `release_unknown` recovery
instructions and never close a broader target. Keep user-owned or unverifiable terminals. Use `keep_worker_open` for a proven reusable agent when requested. Reopening a Task and attaching a supervised existing terminal for a fresh attempt need their corresponding supported actions.
