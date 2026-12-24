# Start independent workers in parallel

Prepare one self-contained spec per worker. Choose the agent and the exact
worktree and host for each. When workers would edit the same files, give
each its own worktree or stage their starts. Use `start_worker` for each
independent worker, in a group of about four at once. If the client can
issue calls concurrently, confirm each receipt independently. Preserve
any Task and Dispatch IDs returned.

Start dependent work when its prerequisites and any decision gates are
settled. End your turn when the current group is launched. Orca wakes you
on mail. Use the receipt or `show_worker` to diagnose a failed or ambiguous
start before sending another start. Never repeat a start with a new ID
because the response was delayed.
