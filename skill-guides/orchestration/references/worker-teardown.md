# Worker teardown

Keep Task outcome, Dispatch attempt, dormant session and proven process
exit distinct. A settled Task can still have live resources.

## Task and Dispatch

`finish_worker` settles the exact Dispatch and Task. The reported outcome
can be succeeded or failed. A terminal worker that exits before reporting
normally returns its Task to ready unless the circuit breaker trips.
An unknown stop has a separate recovery path.

Use `show_worker` on a lost attempt before sending mail or retrying.
`exited` confirms process exit. `lost` can follow pane close, a restart,
failed start, app-server drop or loss of a chat. Unverifiable liveness
cannot justify automatic restart.

## Session and resources

A confirmed report can arm automatic close. A working or needs-input
agent may remain open. Use `keep_worker_open` on the exact Dispatch when requested. This changes resource lifetime independently of Task outcome.
A Dispatch-addressed follow-up can reuse, resume or restart an eligible
worker. Read the receipt. If a legacy paired attachment refuses with
`dispatch_inactive`, follow its recovery path with the exact server and
placement.

`stop_worker` proves exit only with a confirmed stop or observed exit.
A context-only Dispatch can be fenced without a process action. When it
reports `stop_unknown`, check again using `show_worker`. Use `release_worker` for settled resources and `abandon_worker` only for authorized fencing with no physical stop. `release_pending` can
reconcile after reconnect and `release_unknown` needs inspection before a
fresh release attempt. Never substitute a bulk terminal close.

Use `list_workers` for liveness and next steps. Page the results. Paired
server coverage depends on the host's advertised support.
